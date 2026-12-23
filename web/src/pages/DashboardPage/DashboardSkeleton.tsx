import { useState } from 'react'
import Button from '../../components/Button'
import GroupCardSkeleton from '../../components/GroupCard/GroupCardSkeleton'
import SkeletonLines from '../../components/GroupCard/SkeletonLines'
import { SkeletonBlock, SkeletonRegion, SkeletonText } from '../../components/Skeleton'
import NextDeadlineBannerShell from './NextDeadlineBannerShell'
import PasskeyOfferShell from './PasskeyOfferShell'
import banner from './NextDeadlineBanner.module.css'
import passkey from './PasskeyOfferCard.module.css'
import styles from './DashboardPage.module.css'
import { BANNER, readPainelShape, type PainelShape } from './painelShape'

function PasskeySkeleton() {
  return (
    <PasskeyOfferShell
      actions={
        <>
          <Button variant="outline" size="sm" type="button" disabled tabIndex={-1}>
            <SkeletonText text="Criar passkey" />
          </Button>
          <Button variant="ghost" size="sm" type="button" disabled tabIndex={-1}>
            <SkeletonText text="Agora não" />
          </Button>
        </>
      }
    >
      <h2 className={passkey.title}>
        <SkeletonText text="Entre mais rápido neste aparelho" />
      </h2>
      <p className={passkey.hint}>
        <SkeletonText text="Crie uma passkey para entrar com a digital, o rosto ou o PIN, sem abrir o Google." />
      </p>
    </PasskeyOfferShell>
  )
}

function InvitesSkeleton({ invites }: { invites: PainelShape['invites'] }) {
  return (
    <section className={styles.seasonInvites}>
      <h2 className={styles.seasonInvitesTitle}>
        <SkeletonText text="Convites da próxima temporada" />
      </h2>
      <ul className={styles.seasonInvitesList}>
        {invites.map((invite, index) => (
          <li key={index} className={styles.seasonInviteCard}>
            <div className={styles.seasonInviteCopy}>
              <SkeletonLines
                className={styles.seasonInviteName}
                count={invite.name}
                widths={['18ch', '12ch']}
              />
              <SkeletonLines
                className={styles.seasonInviteMeta}
                count={invite.meta}
                widths={['26ch', '14ch']}
              />
            </div>
            <div className={styles.seasonInviteActions}>
              <Button variant="outline" size="sm" disabled tabIndex={-1}>
                <SkeletonText text="Aceitar" />
              </Button>
              <Button variant="outline" size="sm" disabled tabIndex={-1}>
                <SkeletonText text="Ignorar" />
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}

function BannerSkeleton({ kind, lines }: { kind: 'pending' | 'clear'; lines: number }) {
  return (
    <NextDeadlineBannerShell
      kind={kind}
      action={
        kind === 'pending' && (
          <SkeletonBlock className={banner.action}>
            <SkeletonText text="Palpitar agora" />
          </SkeletonBlock>
        )
      }
    >
      <h1>
        <SkeletonText width="12ch" />
      </h1>
      {lines > 0 && <SkeletonLines count={lines} widths={['34ch', '20ch']} />}
    </NextDeadlineBannerShell>
  )
}

function EmptySkeleton({ canCreateGroup }: { canCreateGroup: boolean }) {
  return (
    <div className={styles.emptyState}>
      <h2>
        <SkeletonText text="Nenhum grupo ainda" />
      </h2>
      <p>
        <SkeletonText text="Os bolões do Palpitaê são privados, entre amigos. Não existe bolão aberto para entrar." />
      </p>
      <p>
        <SkeletonText
          text={
            canCreateGroup
              ? 'Crie o seu para ver os jogos e chamar a galera. Se já tem um convite, entre com ele.'
              : 'Peça o link ou o código do convite a quem organiza o grupo.'
          }
        />
      </p>
      <div className={styles.ctaButtons}>
        {canCreateGroup && (
          <Button variant="outline" disabled tabIndex={-1}>
            <SkeletonText text="Criar grupo" />
          </Button>
        )}
        <Button variant="outline" disabled tabIndex={-1}>
          <SkeletonText text="Entrar com convite" />
        </Button>
      </div>
    </div>
  )
}

function GroupsSkeleton({ shape }: { shape: PainelShape }) {
  const { active, finished, pending } = shape
  return (
    <div className={styles.sections} data-columns={active.length && finished.length ? 2 : 1}>
      {active.length > 0 && (
        <section className={styles.groupsContainer}>
          <h2 className={styles.sectionTitle}>
            <SkeletonText text="Seus grupos" />
          </h2>
          <ul className={styles.groupRows}>
            {active.map((lines, index) => (
              <GroupCardSkeleton
                key={index}
                index={index}
                summaryLines={lines.summary}
                statusLines={lines.status}
                pending={index < pending}
              />
            ))}
          </ul>
        </section>
      )}
      {finished.length > 0 && (
        <section className={styles.groupsContainer}>
          <h2 className={styles.sectionTitle}>
            <button type="button" className={styles.collapseToggle} disabled tabIndex={-1}>
              <SkeletonText text="▾ Encerrados" />
            </button>
          </h2>
          <ul className={styles.groupRows}>
            {finished.map((lines, index) => (
              <GroupCardSkeleton
                key={index}
                index={index}
                summaryLines={lines.summary}
                share={lines.share}
              />
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

export default function DashboardSkeleton({
  canCreateGroup,
  showPasskeyOffer,
}: {
  canCreateGroup: boolean
  showPasskeyOffer: boolean
}) {
  const [shape] = useState(readPainelShape)
  const empty = shape.active.length === 0 && shape.finished.length === 0

  return (
    <SkeletonRegion scope="painel" label="Carregando..." className={styles.content}>
      {showPasskeyOffer && shape.passkey && <PasskeySkeleton />}
      {shape.invites.length > 0 && <InvitesSkeleton invites={shape.invites} />}
      {empty ? (
        <EmptySkeleton canCreateGroup={canCreateGroup} />
      ) : (
        <>
          {shape.banner !== BANNER.none && (
            <BannerSkeleton
              kind={shape.banner === BANNER.clear ? 'clear' : 'pending'}
              lines={shape.bannerLines}
            />
          )}
          <GroupsSkeleton shape={shape} />
        </>
      )}
    </SkeletonRegion>
  )
}
