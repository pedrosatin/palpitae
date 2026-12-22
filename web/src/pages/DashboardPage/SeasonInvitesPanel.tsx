import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { trackEvent } from '../../analytics/ga'
import Button from '../../components/Button'
import { acceptSeasonInvite, ignoreSeasonInvite, type SeasonInvite } from '../../lib/seasonInvites'
import { useSeasonInvites } from './hooks/useSeasonInvites'
import styles from './DashboardPage.module.css'

export default function SeasonInvitesPanel() {
  const navigate = useNavigate()
  const { invites, loadError, removeInvite } = useSeasonInvites()
  const [busyId, setBusyId] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  const error = actionError ?? loadError?.message ?? null
  const rows = invites ?? []
  if (rows.length === 0 && !error) return null

  async function handleAccept(invite: SeasonInvite) {
    setBusyId(invite.id)
    setActionError(null)
    trackEvent('click_season_invite_accept')
    try {
      const group = await acceptSeasonInvite(invite.id)
      removeInvite(invite.id)
      void navigate(`/grupos/${group.id}`, { state: { joinedGroupName: group.name } })
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Não foi possível aceitar')
      setBusyId(null)
    }
  }

  async function handleIgnore(invite: SeasonInvite) {
    setBusyId(invite.id)
    setActionError(null)
    trackEvent('click_season_invite_ignore')
    try {
      await ignoreSeasonInvite(invite.id)
      removeInvite(invite.id)
      setBusyId(null)
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Não foi possível ignorar')
      setBusyId(null)
    }
  }

  return (
    <section className={styles.seasonInvites} aria-label="Convites da próxima temporada">
      <h2 className={styles.seasonInvitesTitle}>Convites da próxima temporada</h2>
      {error && (
        <p className={styles.seasonInvitesError} role="alert">
          {error}
        </p>
      )}
      <ul className={styles.seasonInvitesList}>
        {rows.map((invite) => (
          <li key={invite.id} className={styles.seasonInviteCard}>
            <div className={styles.seasonInviteCopy}>
              <p className={styles.seasonInviteName}>{invite.group_name}</p>
              <p className={styles.seasonInviteMeta}>
                {invite.competition_name} {invite.season}
                {invite.source_group_name !== invite.group_name
                  ? ` · de ${invite.source_group_name}`
                  : ''}
              </p>
            </div>
            <div className={styles.seasonInviteActions}>
              <Button
                variant="primary"
                size="sm"
                disabled={busyId === invite.id}
                onClick={() => void handleAccept(invite)}
              >
                {busyId === invite.id ? 'Entrando...' : 'Aceitar'}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={busyId === invite.id}
                onClick={() => void handleIgnore(invite)}
              >
                Ignorar
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}
