export const PUBLIC_DOMAIN = 'costagym.ersona.site'
export const ADMIN_DOMAIN = 'admincosta.ersona.site'

export function isPublicShowcaseHost(hostname = '') {
  return String(hostname).toLowerCase() === PUBLIC_DOMAIN
}

export function resolveAppRoute() {
  if (typeof window === 'undefined') {
    return { route: 'admin_app', cardToken: null, checkInToken: null }
  }

  const host = window.location.hostname.toLowerCase()
  const path = window.location.pathname
  const params = new URLSearchParams(window.location.search)

  const memberMatch = path.match(/^\/member\/([A-Za-z0-9_-]{10,64})\/?$/)
  if (memberMatch) {
    return {
      route: 'public_member_card',
      cardToken: memberMatch[1],
      checkInToken: null,
    }
  }

  if (isPublicShowcaseHost(host)) {
    return {
      route: 'public_home',
      cardToken: null,
      checkInToken: null,
    }
  }

  const queryCard = params.get('card')
  if (queryCard) {
    return {
      route: 'public_member_card',
      cardToken: queryCard,
      checkInToken: null,
    }
  }

  const queryCheckIn = params.get('checkin')
  if (queryCheckIn) {
    return {
      route: 'staff_checkin',
      cardToken: null,
      checkInToken: queryCheckIn,
    }
  }

  return {
    route: 'admin_app',
    cardToken: null,
    checkInToken: null,
  }
}

export function getPublicMemberCardUrl(cardToken) {
  const encoded = encodeURIComponent(String(cardToken || ''))
  if (typeof window === 'undefined') {
    return `https://${PUBLIC_DOMAIN}/member/${encoded}`
  }
  const host = window.location.hostname.toLowerCase()
  if (host === PUBLIC_DOMAIN || host === ADMIN_DOMAIN) {
    return `https://${PUBLIC_DOMAIN}/member/${encoded}`
  }
  return `${window.location.origin}/member/${encoded}`
}
