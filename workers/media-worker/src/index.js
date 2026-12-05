const MAX_BYTES = 5 * 1024 * 1024
const VALID_FOLDERS = new Set(['members', 'qris', 'receipts'])
const KEY_PATTERN = /^(members|qris|receipts)\/[a-f0-9-]{36}\.webp$/i

function resolveCorsHeaders(request, env, allowPublicRead = false) {
  const origin = request.headers.get('Origin') || ''
  const allowed = String(env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)

  const isPagesPreview = /^https:\/\/[a-z0-9-]+\.costagym\.pages\.dev$/i.test(origin)
  const isAllowed = allowed.includes(origin) || isPagesPreview

  const headers = new Headers({
    Vary: 'Origin',
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
  })

  if (isAllowed) {
    headers.set('Access-Control-Allow-Origin', origin)
  } else if (allowPublicRead) {
    headers.set('Access-Control-Allow-Origin', '*')
  }

  return headers
}

function jsonResponse(request, env, body, status = 200) {
  const headers = resolveCorsHeaders(request, env, false)
  headers.set('Content-Type', 'application/json')
  return new Response(JSON.stringify(body), { status, headers })
}

function isWebpMagic(bytes) {
  if (bytes.byteLength < 12) return false
  const v = new Uint8Array(bytes, 0, 12)
  // "RIFF" (0..3) and "WEBP" (8..11)
  return (
    v[0] === 0x52 &&
    v[1] === 0x49 &&
    v[2] === 0x46 &&
    v[3] === 0x46 &&
    v[8] === 0x57 &&
    v[9] === 0x45 &&
    v[10] === 0x42 &&
    v[11] === 0x50
  )
}

async function verifySupabaseStaff(request, env) {
  const authHeader = request.headers.get('Authorization') || ''
  const match = authHeader.match(/^Bearer\s+(.+)$/i)
  if (!match) return { ok: false, status: 401, error: 'Missing Authorization Bearer token' }

  const token = match[1].trim()
  const baseUrl = env.SUPABASE_URL
  const apiKey = env.SUPABASE_PUBLISHABLE_KEY

  const userRes = await fetch(`${baseUrl}/auth/v1/user`, {
    method: 'GET',
    headers: {
      apikey: apiKey,
      Authorization: `Bearer ${token}`,
    },
  })

  if (!userRes.ok) {
    return { ok: false, status: 401, error: 'Invalid or expired Supabase session token' }
  }

  const userData = await userRes.json()
  if (!userData?.id) {
    return { ok: false, status: 401, error: 'Invalid user payload' }
  }

  const profileRes = await fetch(
    `${baseUrl}/rest/v1/profiles?id=eq.${encodeURIComponent(userData.id)}&select=id,is_active,role`,
    {
      method: 'GET',
      headers: {
        apikey: apiKey,
        Authorization: `Bearer ${token}`,
      },
    }
  )

  if (!profileRes.ok) {
    return { ok: false, status: 403, error: 'Unable to verify staff profile' }
  }

  const rows = await profileRes.json()
  const profile = Array.isArray(rows) ? rows[0] : null
  if (!profile || !profile.is_active) {
    return { ok: false, status: 403, error: 'Akun staf tidak aktif' }
  }

  return { ok: true, userId: userData.id, role: profile.role }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url)

    try {
      if (request.method === 'OPTIONS') {
        return new Response(null, {
          status: 204,
          headers: resolveCorsHeaders(request, env, false),
        })
      }

      if (request.method === 'GET' && url.pathname === '/health') {
        return jsonResponse(request, env, { ok: true, service: 'costagym-media' }, 200)
      }

      if (request.method === 'POST' && url.pathname === '/upload') {
        const auth = await verifySupabaseStaff(request, env)
        if (!auth.ok) {
          return jsonResponse(request, env, { error: auth.error }, auth.status)
        }

        const folder = url.searchParams.get('folder') || 'qris'
        if (!VALID_FOLDERS.has(folder)) {
          return jsonResponse(request, env, { error: 'Folder harus members, qris, atau receipts' }, 400)
        }

        const contentType = (request.headers.get('Content-Type') || '').toLowerCase()
        if (!contentType.startsWith('image/webp')) {
          return jsonResponse(request, env, { error: 'Hanya gambar WebP yang didukung' }, 415)
        }

        const lenHeader = Number(request.headers.get('Content-Length') || 0)
        if (lenHeader > MAX_BYTES) {
          return jsonResponse(request, env, { error: 'Ukuran gambar maksimal 5 MB' }, 413)
        }

        const buffer = await request.arrayBuffer()
        if (buffer.byteLength === 0 || buffer.byteLength > MAX_BYTES) {
          return jsonResponse(request, env, { error: 'Ukuran file tidak valid (maksimal 5 MB)' }, 400)
        }
        if (!isWebpMagic(buffer)) {
          return jsonResponse(request, env, { error: 'File bukan gambar WebP yang valid' }, 400)
        }

        const key = `${folder}/${crypto.randomUUID()}.webp`
        await env.MEDIA_BUCKET.put(key, buffer, {
          httpMetadata: {
            contentType: 'image/webp',
            cacheControl:
              folder === 'members'
                ? 'public, max-age=31536000, immutable'
                : 'private, max-age=3600',
          },
          customMetadata: {
            uploadedBy: auth.userId,
            folder,
          },
        })

        console.log(
          JSON.stringify({
            event: 'media_uploaded',
            key,
            bytes: buffer.byteLength,
            userId: auth.userId,
          })
        )

        return jsonResponse(
          request,
          env,
          {
            key,
            url: `${url.origin}/media/${key}`,
          },
          201
        )
      }

      if (url.pathname.startsWith('/media/')) {
        const key = url.pathname.slice('/media/'.length)
        if (!KEY_PATTERN.test(key)) {
          return jsonResponse(request, env, { error: 'Key media tidak valid' }, 400)
        }

        const folder = key.split('/')[0]

        if (request.method === 'DELETE') {
          const auth = await verifySupabaseStaff(request, env)
          if (!auth.ok) {
            return jsonResponse(request, env, { error: auth.error }, auth.status)
          }
          if (auth.role !== 'owner') {
            return jsonResponse(
              request,
              env,
              { error: 'Hanya Owner yang dapat menghapus file media.' },
              403
            )
          }
          await env.MEDIA_BUCKET.delete(key)
          return jsonResponse(request, env, { deleted: true, key }, 200)
        }

        if (request.method === 'GET') {
          if (folder === 'qris' || folder === 'receipts') {
            const auth = await verifySupabaseStaff(request, env)
            if (!auth.ok) {
              return jsonResponse(request, env, { error: auth.error }, auth.status)
            }
          }

          const obj = await env.MEDIA_BUCKET.get(key)
          if (!obj) {
            return jsonResponse(request, env, { error: 'Media tidak ditemukan' }, 404)
          }

          const headers = resolveCorsHeaders(request, env, folder === 'members')
          obj.writeHttpMetadata(headers)
          headers.set('Content-Type', 'image/webp')
          headers.set('X-Content-Type-Options', 'nosniff')
          if (obj.httpEtag) headers.set('ETag', obj.httpEtag)

          return new Response(obj.body, { status: 200, headers })
        }
      }

      return jsonResponse(request, env, { error: 'Not found' }, 404)
    } catch (err) {
      console.error(
        JSON.stringify({
          event: 'worker_error',
          path: url.pathname,
          error: err instanceof Error ? err.message : String(err),
        })
      )
      return jsonResponse(request, env, { error: 'Internal server error' }, 500)
    }
  },
}
