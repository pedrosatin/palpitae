import { parsePreseason, preseasonScheduleText, type Preseason } from '../../lib/preseason'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { trackJoinRequest } from '../../analytics/funnel'
import { trackEvent } from '../../analytics/ga'
import Button from '../../components/Button'
import {
  DetailRow,
  DetailsPlaceholder,
  ParticipantCount,
  PublicEntry,
} from '../../components/PublicEntry/PublicEntry'
import PublicGoogleLogin from '../../components/PublicEntry/PublicGoogleLogin'
import type { CompleteOneTap } from '../../components/PublicEntry/GoogleOneTap'
import { buildApiUrl } from '../../config'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import { apiFetch, readApiError } from '../../lib/api'
import { normalizePublicId } from '../../lib/groupLink'
import type { User } from '../../types'
import styles from '../../components/PublicEntry/PublicEntry.module.css'

type Preview = {
  groupName: string
  competitionName: string | null
  preseason?: Preseason
  memberCount: number
  joinRequestsEnabled: boolean
}

type Membership = { status: 'member'; groupId: string } | { status: 'pending' | 'none' }

type State =
  | { status: 'loading' }
  | { status: 'invalid' }
  | { status: 'unavailable' }
  | { status: 'ready'; preview: Preview }

async function lookupGroup(publicId: string): Promise<State> {
  try {
    const res = await fetch(buildApiUrl(`/public/groups/${encodeURIComponent(publicId)}`))
    if (res.status === 404) return { status: 'invalid' }
    if (!res.ok) return { status: 'unavailable' }
    const body = (await res.json()) as {
      group?: {
        group_name?: unknown
        competition_name?: unknown
        preseason?: unknown
        member_count?: number
        join_requests_enabled?: unknown
      }
    }
    const g = body?.group
    if (
      typeof g?.group_name !== 'string' ||
      !g.group_name.trim() ||
      typeof g.member_count !== 'number' ||
      !Number.isSafeInteger(g.member_count) ||
      g.member_count < 0 ||
      typeof g.join_requests_enabled !== 'boolean'
    )
      return { status: 'unavailable' }
    return {
      status: 'ready',
      preview: {
        groupName: g.group_name,
        competitionName: typeof g.competition_name === 'string' ? g.competition_name : null,
        memberCount: g.member_count,
        preseason: parsePreseason(g.preseason),
        joinRequestsEnabled: g.join_requests_enabled,
      },
    }
  } catch {
    return { status: 'unavailable' }
  }
}

async function lookupMembership(
  publicId: string,
  signal?: AbortSignal,
): Promise<Membership | null> {
  try {
    const res = await apiFetch(
      buildApiUrl(`/groups/join-requests/me?public_id=${encodeURIComponent(publicId)}`),
      { signal },
    )
    if (!res.ok) return null
    const body = (await res.json()) as { status?: string; group_id?: string }
    if (body.status === 'member' && typeof body.group_id === 'string') {
      return { status: 'member', groupId: body.group_id }
    }
    if (body.status === 'pending' || body.status === 'none') {
      return { status: body.status }
    }
    return null
  } catch {
    return null
  }
}

function pageTitle(state: State): string {
  if (state.status === 'ready') return `Pedir para entrar em ${state.preview.groupName}`
  if (state.status === 'invalid') return 'Link inválido'
  return 'Pedido de entrada'
}

interface GroupJoinPageProps {
  user?: User | null
  completeOneTap?: CompleteOneTap
}

/**
 * Página pública do link do grupo (`/grupo/:publicId`). Mostra só nome,
 * campeonato e número de membros. Com conta, o visitante pede entrada.
 */
export default function GroupJoinPage({ user = null, completeOneTap }: GroupJoinPageProps) {
  const { publicId: raw } = useParams()
  const publicId = normalizePublicId(raw)
  return (
    <GroupJoinContent
      key={publicId ?? raw}
      publicId={publicId}
      user={user}
      completeOneTap={completeOneTap}
    />
  )
}

function membershipQueryKey(publicId: string, userId: string) {
  return ['groups', 'join-requests', 'me', publicId, userId] as const
}

function GroupJoinContent({
  publicId,
  user,
  completeOneTap,
}: GroupJoinPageProps & {
  publicId: string | null
  user: User | null
}) {
  const queryClient = useQueryClient()
  const [state, setState] = useState<State>(
    publicId ? { status: 'loading' } : { status: 'invalid' },
  )
  const navigate = useNavigate()
  const [submitting, setSubmitting] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [done, setDone] = useState(false)

  useDocumentTitle(pageTitle(state))

  useEffect(() => {
    if (!publicId) return
    let cancelled = false
    void lookupGroup(publicId).then((result) => {
      if (!cancelled) setState(result)
    })
    return () => {
      cancelled = true
    }
  }, [publicId])

  const membershipQuery = useQuery({
    queryKey: membershipQueryKey(publicId ?? '', user?.id ?? ''),
    enabled: Boolean(publicId && user),
    queryFn: ({ signal }) => lookupMembership(publicId!, signal),
  })
  const membership = user ? (membershipQuery.data ?? null) : null

  async function requestJoin() {
    if (!publicId || !user) return
    trackEvent('click_group_join_pedir')
    setSubmitting(true)
    setMessage(null)
    try {
      const res = await apiFetch(buildApiUrl('/groups/join-requests'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ public_id: publicId }),
      })
      if (!res.ok) {
        const body = (await res
          .clone()
          .json()
          .catch(() => ({}))) as {
          error?: string
          group_id?: string
        }
        if (res.status === 409 && body.group_id && /já é membro/i.test(body.error ?? '')) {
          queryClient.setQueryData(membershipQueryKey(publicId, user.id), {
            status: 'member',
            groupId: body.group_id,
          } satisfies Membership)
          return
        }
        throw new Error(await readApiError(res, 'Não foi possível pedir entrada'))
      }
      trackJoinRequest()
      queryClient.setQueryData(membershipQueryKey(publicId, user.id), {
        status: 'pending',
      } satisfies Membership)
      setDone(true)
      setMessage('Pedido enviado. O dono do grupo vai analisar.')
    } catch (e: unknown) {
      setMessage(e instanceof Error ? e.message : 'Não foi possível pedir entrada')
    } finally {
      setSubmitting(false)
    }
  }

  if (state.status === 'invalid' || !publicId) {
    return (
      <PublicEntry testId="group-join-page">
        <div className={styles.heading}>
          <h1 className={styles.title}>Este link não vale mais</h1>
          <p className={styles.notice}>Peça um link novo a quem te convidou.</p>
        </div>
        <Link to="/" className={styles.landingButton}>
          Conhecer o Palpitae
        </Link>
      </PublicEntry>
    )
  }

  const preview = state.status === 'ready' ? state.preview : null
  const canRequest = preview?.joinRequestsEnabled !== false
  const alreadyMember = membership?.status === 'member'

  return (
    <PublicEntry testId="group-join-page">
      {state.status === 'loading' && <DetailsPlaceholder rows={2} />}
      {state.status === 'unavailable' && (
        <div className={styles.heading}>
          <h1 className={styles.title}>Alguém te chamou para um bolão</h1>
          <p className={styles.notice}>Os detalhes do grupo não carregaram agora.</p>
        </div>
      )}
      {preview && (
        <>
          <div className={styles.heading}>
            <p className={styles.notice}>Peça para participar do bolão</p>
            <h1 className={`${styles.title} ${styles.titleAsync}`}>{preview.groupName}</h1>
          </div>
          <dl className={styles.details}>
            {preview.competitionName && (
              <DetailRow label="Campeonato">{preview.competitionName}</DetailRow>
            )}
            <ParticipantCount count={preview.memberCount} />
            {preview.preseason && <DetailRow label="Pré-temporada">{preseasonScheduleText(preview.preseason)}</DetailRow>}
          </dl>
        </>
      )}

      <p className={styles.free}>Grátis, entre amigos, sem apostas.</p>

      {alreadyMember && membership ? (
        <>
          <p className={styles.notice} role="status">
            Você já participa
          </p>
          <Link
            to={`/grupos/${encodeURIComponent(membership.groupId)}`}
            className={styles.landingButton}
          >
            Ir para o grupo
          </Link>
        </>
      ) : user ? (
        canRequest && !done && membership?.status !== 'pending' ? (
          <Button onClick={requestJoin} disabled={submitting} data-testid="pedir-entrada">
            {submitting ? 'Enviando…' : 'Pedir para participar'}
          </Button>
        ) : null
      ) : (
        canRequest && (
          <PublicGoogleLogin
            label="Entrar com Google para pedir"
            redirect={`/grupo/${publicId}`}
            completeOneTap={completeOneTap}
            oneTapContext="use"
            quickPasskey
          />
        )
      )}

      {membership?.status === 'pending' && !done && (
        <p className={styles.notice} role="status">
          Você já pediu entrada neste grupo. Aguarde a decisão do dono.
        </p>
      )}

      {!canRequest && preview && !alreadyMember && (
        <p className={styles.notice}>Este grupo não está aceitando pedidos pelo link.</p>
      )}
      {message && (
        <p className={styles.notice} role="status">
          {message}
        </p>
      )}
      {user && !alreadyMember && (
        <button type="button" className={styles.landingLink} onClick={() => navigate('/')}>
          Ir para meus grupos
        </button>
      )}
      <Link to="/" className={styles.landingLink}>
        Conhecer o Palpitae
      </Link>
    </PublicEntry>
  )
}
