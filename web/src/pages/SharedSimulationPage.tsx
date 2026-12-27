import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import ErrorState from '../components/ErrorState'
import { PublicEntry } from '../components/PublicEntry/PublicEntry'
import PublicGoogleLogin from '../components/PublicEntry/PublicGoogleLogin'
import type { CompleteOneTap } from '../components/PublicEntry/GoogleOneTap'
import StandingsTab from '../components/StandingsTab'
import { useDocumentTitle } from '../hooks/useDocumentTitle'
import { readStandingsDraftShare } from '../lib/standingsDraftShare'
import { groupDetailQueryOptions } from './GroupDetailPage/hooks'
import { isGroupId } from './GroupDetailPage/types'
import styles from './SharedSimulationPage.module.css'

function pendingLink(pathname: string, hash: string, signedIn: boolean): string {
  if (hash || !signedIn) return hash
  try {
    return sessionStorage.getItem(`palpitae:simulacao:${pathname}`) ?? ''
  } catch {
    return ''
  }
}

function rememberLink(pathname: string, hash: string) {
  try {
    sessionStorage.setItem(`palpitae:simulacao:${pathname}`, hash)
  } catch {
    return
  }
}

function SharedTable({ competitionId, hash }: { competitionId: string; hash: string }) {
  const sharedDraft = readStandingsDraftShare(hash)
  const groupId = isGroupId(sharedDraft.groupId) ? sharedDraft.groupId : undefined
  const groupQuery = useQuery({
    ...groupDetailQueryOptions(groupId ?? ''),
    enabled: groupId !== undefined,
    retry: false,
  })
  const group = groupQuery.data?.competition_id === competitionId ? groupQuery.data : undefined

  return (
    <div className={styles.table}>
      {groupId !== undefined ? (
        <div className={styles.groupSlot}>
          {group ? (
            <Link
              to={`/grupos/${groupId}?tab=standings`}
              className={styles.groupLink}
              title={group.name}
            >
              {group.name}
            </Link>
          ) : null}
        </div>
      ) : null}
      <StandingsTab
        competitionId={competitionId}
        competitionCode={group?.competition_code ?? sharedDraft.competitionCode}
        competitionType={group?.competition_type ?? sharedDraft.competitionType}
        groupId={group?.id}
        groupName={group?.name}
        sharedDraft={sharedDraft}
      />
    </div>
  )
}

function InvalidSimulationLink({ signedIn }: { signedIn: boolean }) {
  return (
    <PublicEntry>
      <ErrorState message="Link da simulação inválido." />
      <Link to="/" className={styles.exitLink}>
        {signedIn ? '← Meus grupos' : 'Ir para o início'}
      </Link>
    </PublicEntry>
  )
}

export default function SharedSimulationPage({
  signedIn = false,
  completeOneTap,
}: {
  signedIn?: boolean
  completeOneTap?: CompleteOneTap
}) {
  const { competitionId } = useParams()
  const { pathname, hash, key } = useLocation()
  const navigate = useNavigate()
  const [restored] = useState<{ pathname: string; key: string; hash: string } | null>(() => {
    const pending = pendingLink(pathname, hash, signedIn)
    return pending ? { pathname, key, hash: pending } : null
  })
  const restoredHash =
    restored && restored.pathname === pathname && restored.key === key ? restored.hash : ''
  useDocumentTitle('Simulação')

  useEffect(() => {
    if (signedIn && !hash && restoredHash) {
      rememberLink(pathname, '')
      void navigate({ pathname, hash: restoredHash }, { replace: true })
    }
  }, [signedIn, hash, restoredHash, pathname, navigate])

  if (!competitionId || !/^[\w-]+$/.test(competitionId)) {
    return <InvalidSimulationLink signedIn={signedIn} />
  }

  if (!signedIn) {
    return (
      <PublicEntry>
        <h1>Simulação</h1>
        <p>Entre para carregar os resultados do campeonato e abrir a simulação.</p>
        <PublicGoogleLogin
          redirect={pathname}
          onBeforeRedirect={() => rememberLink(pathname, hash)}
          completeOneTap={completeOneTap}
          quickPasskey
        />
      </PublicEntry>
    )
  }

  return (
    <main className={styles.root}>
      <Link to="/" className={styles.backLink}>
        ← Meus grupos
      </Link>
      <h1>Simulação</h1>
      <SharedTable key={key} competitionId={competitionId} hash={hash || restoredHash} />
    </main>
  )
}
