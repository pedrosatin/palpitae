import { preseasonScheduleText } from '../../lib/preseason'
import { Link, useParams } from 'react-router-dom'
import {
  DetailRow,
  DetailsPlaceholder,
  ParticipantCount,
  PublicEntry,
} from '../../components/PublicEntry/PublicEntry'
import PublicGoogleLogin from '../../components/PublicEntry/PublicGoogleLogin'
import type { CompleteOneTap } from '../../components/PublicEntry/GoogleOneTap'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import { markInviteAccepted, normalizeInviteCode } from '../../lib/invite'
import { describeScoring, type InvitePreview } from '../../lib/invitePreview'
import styles from '../../components/PublicEntry/PublicEntry.module.css'
import { type InviteState, useInvitePreview } from './useInvitePreview'

function inviteTitle(state: InviteState): string {
  switch (state.status) {
    case 'ready':
      return `Convite para ${state.preview.groupName}`
    case 'invalid':
      return 'Convite inválido'
    case 'loading':
    case 'unavailable':
      return 'Convite'
  }
}

/**
 * Página de convite para quem ainda não tem sessão (`/convite/:code`).
 *
 * Mostra só o que o endpoint público entrega. O botão marca o convite como
 * aceito nesta aba e volta do Google em `/?convite=CODE`, onde o Dashboard faz a
 * entrada no grupo sem pedir confirmação.
 */
export default function InvitePage({ completeOneTap }: { completeOneTap?: CompleteOneTap }) {
  const { code: rawCode } = useParams()
  const code = normalizeInviteCode(rawCode)
  return <InviteContent key={code ?? rawCode} code={code} completeOneTap={completeOneTap} />
}

function InviteContent({
  code,
  completeOneTap,
}: {
  code: string | null
  completeOneTap?: CompleteOneTap
}) {
  const state = useInvitePreview(code)

  useDocumentTitle(inviteTitle(state))

  if (state.status === 'invalid' || !code) return <InvalidInvite code={code} />

  return (
    <PublicEntry>
      {state.status === 'loading' && <DetailsPlaceholder rows={3} />}

      {state.status === 'unavailable' && (
        <div className={styles.heading}>
          <h1 className={styles.title}>Você recebeu um convite para um bolão</h1>
          <p className={styles.notice}>
            Os detalhes do grupo não carregaram agora. Entre para ver o convite.
          </p>
        </div>
      )}

      {state.status === 'ready' && <InviteDetails preview={state.preview} />}

      <InviteActions
        code={code}
        ready={state.status === 'ready'}
        completeOneTap={state.status === 'loading' ? undefined : completeOneTap}
      />

      <Link to="/" className={styles.landingLink}>
        Conhecer o Palpitae
      </Link>
    </PublicEntry>
  )
}

function InviteActions({
  code,
  ready,
  completeOneTap,
}: {
  code: string
  ready: boolean
  completeOneTap?: CompleteOneTap
}) {
  return (
    <>
      <p className={styles.free}>Grátis, entre amigos, sem apostas.</p>
      <PublicGoogleLogin
        label="Entrar com Google e participar"
        redirect={`?convite=${encodeURIComponent(code)}`}
        onBeforeRedirect={ready ? () => markInviteAccepted(code) : undefined}
        completeOneTap={completeOneTap}
        oneTapContext="use"
        quickPasskey
      >
        <p className={styles.notice} aria-hidden={!ready}>
          {ready ? 'Depois do login, você já entra no grupo.' : '\u00a0'}
        </p>
      </PublicGoogleLogin>
    </>
  )
}

function InviteDetails({ preview }: { preview: InvitePreview }) {
  const scoring = describeScoring(preview.pointsExact, preview.pointsWinner)
  return (
    <>
      <div className={styles.heading}>
        <p className={styles.notice}>
          {preview.adminName
            ? `${preview.adminName} te chamou para o bolão`
            : 'Você recebeu um convite para o bolão'}
        </p>
        <h1 className={`${styles.title} ${styles.titleAsync}`}>{preview.groupName}</h1>
      </div>
      <dl className={styles.details}>
        {preview.competitionName && (
          <DetailRow label="Campeonato">{preview.competitionName}</DetailRow>
        )}
        <ParticipantCount count={preview.memberCount} />
        {preview.preseason && <DetailRow label="Pré-temporada">{preseasonScheduleText(preview.preseason)}</DetailRow>}
        {scoring && <DetailRow label="Pontos">{scoring}</DetailRow>}
      </dl>
    </>
  )
}

function InvalidInvite({ code }: { code: string | null }) {
  return (
    <PublicEntry>
      <div className={styles.heading}>
        <h1 className={styles.title}>Este convite não vale mais</h1>
        <p className={styles.notice}>Peça um link novo a quem te convidou.</p>
      </div>
      <Link to="/" className={styles.landingButton}>
        Conhecer o Palpitae
      </Link>
      {code && (
        <Link to={`/entrar?convite=${encodeURIComponent(code)}`} className={styles.landingLink}>
          Já tem conta? Entre para conferir
        </Link>
      )}
    </PublicEntry>
  )
}
