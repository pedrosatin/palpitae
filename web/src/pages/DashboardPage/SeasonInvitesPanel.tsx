import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { trackEvent } from '../../analytics/ga'
import Button from '../../components/Button'
import {
  acceptSeasonInvite,
  fetchSeasonInvites,
  ignoreSeasonInvite,
  type SeasonInvite,
} from '../../lib/seasonInvites'
import styles from './DashboardPage.module.css'

export default function SeasonInvitesPanel() {
  const navigate = useNavigate()
  const [invites, setInvites] = useState<SeasonInvite[] | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      setInvites(await fetchSeasonInvites())
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar convites')
      setInvites([])
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  if (invites === null) return null
  if (invites.length === 0 && !error) return null

  async function handleAccept(invite: SeasonInvite) {
    setBusyId(invite.id)
    setError(null)
    trackEvent('click_season_invite_accept')
    try {
      const group = await acceptSeasonInvite(invite.id)
      setInvites((prev) => (prev ?? []).filter((row) => row.id !== invite.id))
      navigate(`/grupos/${group.id}`, { state: { joinedGroupName: group.name } })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível aceitar')
      setBusyId(null)
    }
  }

  async function handleIgnore(invite: SeasonInvite) {
    setBusyId(invite.id)
    setError(null)
    trackEvent('click_season_invite_ignore')
    try {
      await ignoreSeasonInvite(invite.id)
      setInvites((prev) => (prev ?? []).filter((row) => row.id !== invite.id))
      setBusyId(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível ignorar')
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
        {invites.map((invite) => (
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
