import { useCallback, useEffect, useId, useState } from 'react'
import { authRepo, normalizePermissions } from '../repositories/authRepo'
import { t } from '../utils/i18n'

const PERMISSION_KEYS = [
  { key: 'dashboard', labelKey: 'permDashboard' },
  { key: 'view_shift_history', labelKey: 'permShiftHistory' },
  { key: 'edit_members', labelKey: 'permEditMembers' },
  { key: 'edit_transactions', labelKey: 'permEditTransactions' },
  { key: 'manage_pricing', labelKey: 'permManagePricing' },
]

const EMPTY_CREATE_FORM = {
  username: '',
  fullName: '',
  password: '',
  role: 'kasir',
  permissions: normalizePermissions('kasir', {}),
}

function PasswordToggle({ visible, onToggle, label }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={label}
      aria-pressed={visible}
      className="absolute right-1 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded text-ink-muted hover:text-abyssal"
    >
      <svg className="h-4 w-4" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6">
        <path d="M1.8 10S4.8 4.8 10 4.8 18.2 10 18.2 10 15.2 15.2 10 15.2 1.8 10 1.8 10Z" />
        <circle cx="10" cy="10" r="2.6" />
        {visible ? <path d="M3 3l14 14" /> : null}
      </svg>
    </button>
  )
}

export function StaffManagementSection({ currentProfile, lang = 'id' }) {
  const formPrefix = useId()
  const [staffList, setStaffList] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [actionError, setActionError] = useState('')
  const [actionSuccess, setActionSuccess] = useState('')
  const [showCreateForm, setShowCreateForm] = useState(false)
  const [showCreatePermissions, setShowCreatePermissions] = useState(false)
  const [createForm, setCreateForm] = useState(EMPTY_CREATE_FORM)
  const [creating, setCreating] = useState(false)
  const [editingStaff, setEditingStaff] = useState(null)
  const [editPassword, setEditPassword] = useState('')
  const [showCreatePassword, setShowCreatePassword] = useState(false)
  const [showEditPassword, setShowEditPassword] = useState(false)
  const [savingEdit, setSavingEdit] = useState(false)
  const [confirmDeleteUser, setConfirmDeleteUser] = useState(null)
  const [deleting, setDeleting] = useState(false)
  const [confirmLogoutUser, setConfirmLogoutUser] = useState(null)
  const [loggingOut, setLoggingOut] = useState(false)

  const loadStaff = useCallback(async () => {
    setLoading(true)
    setLoadError('')
    try {
      const list = await authRepo.listStaff()
      setStaffList(list)
    } catch (err) {
      setLoadError(err.message || 'Gagal memuat akun karyawan.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    authRepo
      .listStaff()
      .then((list) => {
        if (!active) return
        setStaffList(list)
        setLoadError('')
      })
      .catch((err) => {
        if (!active) return
        setLoadError(err.message || 'Gagal memuat akun karyawan.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (!editingStaff && !confirmDeleteUser && !confirmLogoutUser) return undefined
    const handleKey = (e) => {
      if (e.key === 'Escape') {
        if (confirmDeleteUser) setConfirmDeleteUser(null)
        else if (confirmLogoutUser) setConfirmLogoutUser(null)
        else if (editingStaff) setEditingStaff(null)
      }
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [editingStaff, confirmDeleteUser, confirmLogoutUser])

  const handleCreate = async (e) => {
    e.preventDefault()
    setActionError('')
    setActionSuccess('')
    setCreating(true)
    try {
      await authRepo.createStaff({
        username: createForm.username.trim().toLowerCase(),
        fullName: createForm.fullName.trim(),
        password: createForm.password,
        role: createForm.role,
        permissions: createForm.permissions,
      })
      setCreateForm(EMPTY_CREATE_FORM)
      setShowCreatePermissions(false)
      setShowCreateForm(false)
      setActionSuccess('Akun karyawan baru berhasil dibuat.')
      await loadStaff()
    } catch (err) {
      setActionError(err.message || 'Gagal menambah akun karyawan.')
    } finally {
      setCreating(false)
    }
  }

  const handleSaveEdit = async (e) => {
    e.preventDefault()
    if (!editingStaff) return
    setActionError('')
    setActionSuccess('')
    setSavingEdit(true)
    try {
      await authRepo.updateStaff({
        userId: editingStaff.id,
        username: editingStaff.username.trim().toLowerCase(),
        fullName: editingStaff.fullName,
        role: editingStaff.role,
        isActive: editingStaff.isActive,
        permissions: editingStaff.permissions,
        ...(editPassword ? { password: editPassword } : {}),
      })
      setEditingStaff(null)
      setEditPassword('')
      setActionSuccess('Perubahan akun karyawan berhasil disimpan.')
      await loadStaff()
    } catch (err) {
      setActionError(err.message || 'Gagal menyimpan perubahan karyawan.')
    } finally {
      setSavingEdit(false)
    }
  }

  const handleLogoutConfirm = async () => {
    if (!confirmLogoutUser) return
    setActionError('')
    setActionSuccess('')
    setLoggingOut(true)
    try {
      await authRepo.signOutStaffEverywhere(confirmLogoutUser.id)
      setConfirmLogoutUser(null)
      setActionSuccess(`Semua sesi @${confirmLogoutUser.username} dikeluarkan.`)
    } catch (err) {
      setActionError(err.message || 'Gagal mengeluarkan sesi karyawan.')
    } finally {
      setLoggingOut(false)
    }
  }

  const handleDeleteConfirm = async () => {
    if (!confirmDeleteUser) return
    setActionError('')
    setActionSuccess('')
    setDeleting(true)
    try {
      await authRepo.deleteStaff(confirmDeleteUser.id)
      setConfirmDeleteUser(null)
      setActionSuccess('Akun karyawan berhasil dihapus.')
      await loadStaff()
    } catch (err) {
      setActionError(err.message || 'Gagal menghapus akun karyawan.')
    } finally {
      setDeleting(false)
    }
  }

  return (
    <section className="rounded-lg border border-border-subtle bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle px-5 py-4">
        <div>
          <h2 className="text-base font-bold text-abyssal">{t(lang, 'staffManagement')}</h2>
          <p className="text-xs text-ink-muted mt-0.5">
            Kelola username, password, tipe akun Owner/Staff, serta izin akses khusus tiap karyawan.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setActionError('')
            setActionSuccess('')
            setShowCreateForm((prev) => !prev)
          }}
          className="min-h-[40px] rounded-md bg-brand-primary px-3.5 text-xs font-semibold text-white hover:bg-brand-primary-hover transition-colors"
        >
          {showCreateForm ? t(lang, 'cancel') : `+ ${t(lang, 'addStaff')}`}
        </button>
      </div>

      {actionError ? (
        <div
          role="alert"
          className="mx-5 mt-4 rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-signal-danger"
        >
          {actionError}
        </div>
      ) : null}

      {actionSuccess ? (
        <div
          role="status"
          className="mx-5 mt-4 rounded-md border border-emerald-200 bg-[#F0FDF4] px-3.5 py-2.5 text-xs font-semibold text-signal-success"
        >
          {actionSuccess}
        </div>
      ) : null}

      {showCreateForm ? (
        <form
          onSubmit={handleCreate}
          className="border-b border-border-subtle bg-canvas px-5 py-4 space-y-4"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label
                htmlFor={`${formPrefix}-username`}
                className="block text-xs font-semibold text-abyssal mb-1"
              >
                {t(lang, 'username')}
              </label>
              <input
                id={`${formPrefix}-username`}
                type="text"
                required
                minLength={3}
                value={createForm.username}
                onChange={(e) =>
                  setCreateForm((prev) => ({
                    ...prev,
                    username: e.target.value.toLowerCase().replace(/[^a-z0-9._-]/g, ''),
                  }))
                }
                placeholder="staff.pagi"
                className="w-full min-h-[40px] rounded-md border border-border-subtle bg-surface px-3 text-sm font-mono text-abyssal"
              />
            </div>

            <div>
              <label
                htmlFor={`${formPrefix}-fullname`}
                className="block text-xs font-semibold text-abyssal mb-1"
              >
                {t(lang, 'fullName')}
              </label>
              <input
                id={`${formPrefix}-fullname`}
                type="text"
                required
                value={createForm.fullName}
                onChange={(e) => setCreateForm((prev) => ({ ...prev, fullName: e.target.value }))}
                placeholder="Nama karyawan"
                className="w-full min-h-[40px] rounded-md border border-border-subtle bg-surface px-3 text-sm text-abyssal"
              />
            </div>

            <div>
              <label
                htmlFor={`${formPrefix}-password`}
                className="block text-xs font-semibold text-abyssal mb-1"
              >
                {t(lang, 'password')}
              </label>
              <div className="relative">
                <input
                  id={`${formPrefix}-password`}
                  type={showCreatePassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  value={createForm.password}
                  onChange={(e) => setCreateForm((prev) => ({ ...prev, password: e.target.value }))}
                  placeholder="Min. 6 karakter"
                  className="w-full min-h-[40px] rounded-md border border-border-subtle bg-surface pl-3 pr-10 text-sm text-abyssal"
                />
                <PasswordToggle
                  visible={showCreatePassword}
                  onToggle={() => setShowCreatePassword((v) => !v)}
                  label={t(lang, showCreatePassword ? 'hidePassword' : 'showPassword')}
                />
              </div>
            </div>

            <div>
              <label
                htmlFor={`${formPrefix}-role`}
                className="block text-xs font-semibold text-abyssal mb-1"
              >
                {t(lang, 'role')}
              </label>
              <select
                id={`${formPrefix}-role`}
                value={createForm.role}
                onChange={(e) => {
                  const nextRole = e.target.value
                  setCreateForm((prev) => ({
                    ...prev,
                    role: nextRole,
                    permissions: normalizePermissions(
                      nextRole,
                      nextRole === 'kasir' ? {} : prev.permissions
                    ),
                  }))
                  if (nextRole !== 'kasir') setShowCreatePermissions(false)
                }}
                className="w-full min-h-[40px] rounded-md border border-border-subtle bg-surface px-3 text-sm font-medium text-abyssal"
              >
                <option value="kasir">{t(lang, 'kasir')}</option>
                <option value="owner">{t(lang, 'owner')}</option>
              </select>
            </div>
          </div>

          {createForm.role === 'kasir' ? (
            <div className="rounded-md border border-border-subtle bg-surface overflow-hidden">
              <button
                type="button"
                aria-expanded={showCreatePermissions}
                onClick={() => setShowCreatePermissions((prev) => !prev)}
                className="w-full min-h-[40px] px-3.5 py-2 flex items-center justify-between gap-2 text-left text-xs font-semibold text-abyssal hover:bg-surface-muted transition-colors"
              >
                <span>
                  {t(lang, 'permissionsLabel')} (
                  {Object.values(createForm.permissions).filter(Boolean).length} dipilih)
                </span>
                <span className="font-mono text-[11px] text-ink-muted">
                  {showCreatePermissions ? '▲ Tutup' : '▼ Pilih'}
                </span>
              </button>

              {showCreatePermissions ? (
                <div className="border-t border-border-subtle p-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 bg-canvas/50">
                  {PERMISSION_KEYS.map((perm) => (
                    <label
                      key={perm.key}
                      className="flex items-center gap-2.5 rounded-md border border-border-subtle bg-surface px-3 py-2 text-xs font-medium text-abyssal cursor-pointer hover:bg-brand-tint"
                    >
                      <input
                        type="checkbox"
                        checked={Boolean(createForm.permissions[perm.key])}
                        onChange={(e) =>
                          setCreateForm((prev) => ({
                            ...prev,
                            permissions: { ...prev.permissions, [perm.key]: e.target.checked },
                          }))
                        }
                        className="h-4 w-4 accent-[#0F766E]"
                      />
                      <span>{t(lang, perm.labelKey)}</span>
                    </label>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="min-h-[40px] rounded-md border border-border-subtle bg-surface px-4 text-xs font-semibold text-abyssal hover:bg-surface-muted"
            >
              {t(lang, 'cancel')}
            </button>
            <button
              type="submit"
              disabled={creating}
              className="min-h-[40px] rounded-md bg-brand-primary px-4 text-xs font-semibold text-white hover:bg-brand-primary-hover disabled:opacity-60"
            >
              {creating ? t(lang, 'saving') : t(lang, 'createStaffBtn')}
            </button>
          </div>
        </form>
      ) : null}

      {loading ? (
        <div className="p-6 text-sm text-ink-muted">{t(lang, 'loadingData')}</div>
      ) : loadError ? (
        <div className="p-6 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-signal-danger">{loadError}</p>
          <button
            type="button"
            onClick={loadStaff}
            className="min-h-[38px] rounded-md border border-border-subtle bg-surface px-3 text-xs font-semibold text-abyssal hover:bg-surface-muted"
          >
            {t(lang, 'retry')}
          </button>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-border-subtle bg-canvas text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                <th className="py-3 px-5">Username</th>
                <th className="py-3 px-4">{t(lang, 'fullName')}</th>
                <th className="py-3 px-4">{t(lang, 'role')}</th>
                <th className="py-3 px-4">Hak Akses</th>
                <th className="py-3 px-4">{t(lang, 'status')}</th>
                <th className="py-3 px-5 text-right">{t(lang, 'actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle text-sm">
              {staffList.map((staff) => {
                const isSelf = staff.id === currentProfile?.id
                const activePerms = PERMISSION_KEYS.filter((p) => staff.permissions?.[p.key])

                return (
                  <tr key={staff.id} className="hover:bg-canvas/70 transition-colors">
                    <td className="py-3.5 px-5 font-mono text-xs font-semibold text-abyssal">
                      @{staff.username}
                      {isSelf ? (
                        <span className="ml-2 rounded bg-brand-tint px-1.5 py-0.5 text-[10px] font-sans font-semibold text-brand-primary-hover border border-brand-border">
                          Anda
                        </span>
                      ) : null}
                    </td>
                    <td className="py-3.5 px-4 font-semibold text-abyssal">{staff.fullName}</td>
                    <td className="py-3.5 px-4">
                      <span
                        className={`inline-flex rounded px-2 py-0.5 text-xs font-semibold ${
                          staff.role === 'owner'
                            ? 'bg-abyssal text-white'
                            : 'bg-surface-muted text-abyssal'
                        }`}
                      >
                        {staff.role === 'owner' ? t(lang, 'owner') : t(lang, 'kasir')}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-xs text-ink-muted">
                      {staff.role === 'owner' ? (
                        <span className="font-medium text-abyssal">Semua Akses</span>
                      ) : activePerms.length === 0 ? (
                        <span>Operasional Dasar Staff</span>
                      ) : (
                        <div className="flex flex-wrap gap-1">
                          {activePerms.map((p) => (
                            <span
                              key={p.key}
                              className="rounded border border-border-subtle bg-canvas px-1.5 py-0.5 text-[11px] font-medium text-abyssal"
                            >
                              {t(lang, p.labelKey)}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="py-3.5 px-4">
                      <span
                        className={`inline-flex rounded px-2 py-0.5 text-xs font-semibold ${
                          staff.isActive
                            ? 'bg-[#F0FDF4] text-signal-success border border-emerald-200'
                            : 'bg-red-50 text-signal-danger border border-red-200'
                        }`}
                      >
                        {staff.isActive ? t(lang, 'activeStatus') : t(lang, 'inactiveStatus')}
                      </span>
                    </td>
                    <td className="py-3.5 px-5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setActionError('')
                            setActionSuccess('')
                            setEditPassword('')
                            setEditingStaff({
                              ...staff,
                              permissions: { ...staff.permissions },
                            })
                          }}
                          className="min-h-[34px] rounded border border-border-subtle bg-surface px-2.5 text-xs font-semibold text-abyssal hover:bg-surface-muted"
                        >
                          {t(lang, 'editBtn')}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setActionError('')
                            setActionSuccess('')
                            setConfirmLogoutUser(staff)
                          }}
                          className="min-h-[34px] rounded border border-amber-300 bg-surface px-2.5 text-xs font-semibold text-[#92400E] hover:bg-amber-50"
                        >
                          Logout semua
                        </button>
                        {!isSelf ? (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteUser(staff)}
                            className="min-h-[34px] rounded border border-red-200 bg-surface px-2.5 text-xs font-semibold text-signal-danger hover:bg-red-50"
                          >
                            {t(lang, 'deleteBtn')}
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {editingStaff ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-staff-title"
        >
          <button
            type="button"
            aria-label={t(lang, 'close')}
            onClick={savingEdit ? undefined : () => setEditingStaff(null)}
            className="fixed inset-0 bg-abyssal/50 cursor-default"
          />
          <div className="relative z-10 w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-lg border border-border-subtle bg-surface shadow-lg">
            <div className="flex items-center justify-between border-b border-border-subtle px-5 py-4">
              <div>
                <h4 id="edit-staff-title" className="text-base font-bold text-abyssal">
                  {t(lang, 'editStaff')}
                </h4>
                <p className="text-xs font-mono text-ink-muted">@{editingStaff.username}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingStaff(null)}
                aria-label={t(lang, 'close')}
                className="min-h-[36px] min-w-[36px] rounded border border-border-subtle text-sm font-semibold text-ink-muted hover:text-abyssal hover:bg-surface-muted"
              >
                ×
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor={`${formPrefix}-edit-username`}
                    className="block text-xs font-semibold text-abyssal mb-1"
                  >
                    {t(lang, 'username')}
                  </label>
                  <input
                    id={`${formPrefix}-edit-username`}
                    type="text"
                    required
                    minLength={3}
                    value={editingStaff.username}
                    onChange={(e) =>
                      setEditingStaff((prev) => ({
                        ...prev,
                        username: e.target.value.toLowerCase().replace(/[^a-z0-9._-]/g, ''),
                      }))
                    }
                    className="w-full min-h-[40px] rounded-md border border-border-subtle bg-surface px-3 font-mono text-sm text-abyssal"
                  />
                </div>

                <div>
                  <label
                    htmlFor={`${formPrefix}-edit-name`}
                    className="block text-xs font-semibold text-abyssal mb-1"
                  >
                    {t(lang, 'fullName')}
                  </label>
                  <input
                    id={`${formPrefix}-edit-name`}
                    type="text"
                    required
                    value={editingStaff.fullName}
                    onChange={(e) =>
                      setEditingStaff((prev) => ({ ...prev, fullName: e.target.value }))
                    }
                    className="w-full min-h-[40px] rounded-md border border-border-subtle bg-surface px-3 text-sm text-abyssal"
                  />
                </div>

                <div>
                  <label
                    htmlFor={`${formPrefix}-edit-role`}
                    className="block text-xs font-semibold text-abyssal mb-1"
                  >
                    {t(lang, 'role')}
                  </label>
                  <select
                    id={`${formPrefix}-edit-role`}
                    disabled={editingStaff.id === currentProfile?.id}
                    value={editingStaff.role}
                    onChange={(e) =>
                      setEditingStaff((prev) => ({
                        ...prev,
                        role: e.target.value,
                        permissions: normalizePermissions(e.target.value, prev.permissions),
                      }))
                    }
                    className="w-full min-h-[40px] rounded-md border border-border-subtle bg-surface px-3 text-sm font-medium text-abyssal disabled:bg-canvas"
                  >
                    <option value="kasir">{t(lang, 'kasir')}</option>
                    <option value="owner">{t(lang, 'owner')}</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor={`${formPrefix}-edit-pass`}
                    className="block text-xs font-semibold text-abyssal mb-1"
                  >
                    {t(lang, 'newPasswordOptional')}
                  </label>
                  <div className="relative">
                    <input
                      id={`${formPrefix}-edit-pass`}
                      type={showEditPassword ? 'text' : 'password'}
                      minLength={6}
                      value={editPassword}
                      onChange={(e) => setEditPassword(e.target.value)}
                      placeholder="Kosongkan jika tetap"
                      className="w-full min-h-[40px] rounded-md border border-border-subtle bg-surface pl-3 pr-10 text-sm text-abyssal"
                    />
                    <PasswordToggle
                      visible={showEditPassword}
                      onToggle={() => setShowEditPassword((v) => !v)}
                      label={t(lang, showEditPassword ? 'hidePassword' : 'showPassword')}
                    />
                  </div>
                </div>
              </div>

              {editingStaff.id !== currentProfile?.id ? (
                <label className="flex items-center gap-2.5 rounded-md border border-border-subtle bg-canvas px-3 py-2.5 text-xs font-semibold text-abyssal cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(editingStaff.isActive)}
                    onChange={(e) =>
                      setEditingStaff((prev) => ({ ...prev, isActive: e.target.checked }))
                    }
                    className="h-4 w-4 accent-[#0F766E]"
                  />
                  <span>Akun Aktif (dapat login ke admin Costa Gym)</span>
                </label>
              ) : null}

              {editingStaff.role === 'kasir' ? (
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-abyssal">
                    {t(lang, 'permissionsLabel')}
                  </p>
                  <div className="grid grid-cols-1 gap-2">
                    {PERMISSION_KEYS.map((perm) => (
                      <label
                        key={perm.key}
                        className="flex items-center gap-2.5 rounded-md border border-border-subtle bg-surface px-3 py-2 text-xs font-medium text-abyssal cursor-pointer hover:bg-brand-tint"
                      >
                        <input
                          type="checkbox"
                          checked={Boolean(editingStaff.permissions?.[perm.key])}
                          onChange={(e) =>
                            setEditingStaff((prev) => ({
                              ...prev,
                              permissions: {
                                ...prev.permissions,
                                [perm.key]: e.target.checked,
                              },
                            }))
                          }
                          className="h-4 w-4 accent-[#0F766E]"
                        />
                        <span>{t(lang, perm.labelKey)}</span>
                      </label>
                    ))}
                  </div>
                </div>
              ) : null}

              <div className="flex justify-end gap-2 pt-2 border-t border-border-subtle">
                <button
                  type="button"
                  onClick={() => setEditingStaff(null)}
                  className="min-h-[40px] rounded-md border border-border-subtle bg-surface px-4 text-xs font-semibold text-abyssal hover:bg-surface-muted"
                >
                  {t(lang, 'cancel')}
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="min-h-[40px] rounded-md bg-brand-primary px-4 text-xs font-semibold text-white hover:bg-brand-primary-hover disabled:opacity-60"
                >
                  {savingEdit ? t(lang, 'saving') : t(lang, 'save')}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {confirmDeleteUser ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-staff-title"
        >
          <button
            type="button"
            aria-label={t(lang, 'close')}
            onClick={deleting ? undefined : () => setConfirmDeleteUser(null)}
            className="fixed inset-0 bg-abyssal/50 cursor-default"
          />
          <div className="relative z-10 w-full max-w-sm rounded-lg border border-border-subtle bg-surface p-5 shadow-lg space-y-4">
            <h4 id="delete-staff-title" className="text-base font-bold text-abyssal">
              {t(lang, 'deleteStaff')}?
            </h4>
            <p className="text-sm text-ink-muted">
              Hapus akun <strong className="text-abyssal">@{confirmDeleteUser.username}</strong> (
              {confirmDeleteUser.fullName})? Karyawan ini tidak akan bisa masuk lagi.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteUser(null)}
                className="min-h-[40px] rounded-md border border-border-subtle bg-surface px-4 text-xs font-semibold text-abyssal hover:bg-surface-muted"
              >
                {t(lang, 'cancel')}
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleDeleteConfirm}
                className="min-h-[40px] rounded-md bg-signal-danger px-4 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-60"
              >
                {deleting ? t(lang, 'saving') : t(lang, 'deleteStaff')}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {confirmLogoutUser ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="logout-staff-title"
        >
          <button
            type="button"
            aria-label={t(lang, 'close')}
            onClick={loggingOut ? undefined : () => setConfirmLogoutUser(null)}
            className="fixed inset-0 bg-abyssal/50 cursor-default"
          />
          <div className="relative z-10 w-full max-w-sm rounded-lg border border-border-subtle bg-surface p-5 shadow-lg space-y-4">
            <h4 id="logout-staff-title" className="text-base font-bold text-abyssal">
              Keluarkan semua sesi?
            </h4>
            <p className="text-sm text-ink-muted">
              Akun <strong className="text-abyssal">@{confirmLogoutUser.username}</strong> akan keluar dari
              semua perangkat yang sedang login. Karyawan dapat masuk lagi dengan username dan password.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmLogoutUser(null)}
                className="min-h-[40px] rounded-md border border-border-subtle bg-surface px-4 text-xs font-semibold text-abyssal hover:bg-surface-muted"
              >
                {t(lang, 'cancel')}
              </button>
              <button
                type="button"
                disabled={loggingOut}
                onClick={handleLogoutConfirm}
                className="min-h-[40px] rounded-md bg-abyssal px-4 text-xs font-semibold text-white disabled:opacity-60"
              >
                {loggingOut ? t(lang, 'saving') : 'Ya, Keluarkan'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  )
}
