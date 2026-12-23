import avatar from '../Avatar/Avatar.module.css'
import Button from '../Button'
import { SkeletonBlock, SkeletonRegion, SkeletonText, skeletonCount } from '../Skeleton'
import { MemberRow, RequestRow } from './MemberShells'
import styles from './MembersTab.module.css'

const SKELETON_MEMBERS = 3
const MAX_SKELETON_MEMBERS = 12
const MAX_SKELETON_REQUESTS = 5
const NAME_WIDTHS = ['8ch', '11ch', '7ch', '10ch', '9ch']

const AVATAR = <SkeletonBlock className={avatar.fallback} />

function ActionSkeleton({
  variant,
  label,
}: {
  variant: 'primary' | 'outline' | 'danger'
  label: string
}) {
  return (
    <Button variant={variant} size="sm" disabled tabIndex={-1}>
      <SkeletonText text={label} />
    </Button>
  )
}

function RequestsSkeleton({ count }: { count: number }) {
  return (
    <section className={styles.requests}>
      <h3 className={styles.requestsTitle}>
        <SkeletonText text="Pedidos pendentes (0)" />
      </h3>
      <ul className={styles.requestsList}>
        {Array.from({ length: count }, (_, index) => (
          <li key={index} className={styles.requestRow}>
            <RequestRow
              avatar={AVATAR}
              info={<SkeletonText width={NAME_WIDTHS[index % NAME_WIDTHS.length]} />}
              actions={
                <>
                  <ActionSkeleton variant="outline" label="Recusar" />
                  <ActionSkeleton variant="primary" label="Aprovar" />
                </>
              }
            />
          </li>
        ))}
      </ul>
    </section>
  )
}

export default function MembersSkeleton({
  groupId,
  members,
  requests = 0,
  canManage = false,
  label = 'Carregando membros...',
}: {
  groupId: string
  members?: number
  requests?: number
  canManage?: boolean
  label?: string
}) {
  const rows = skeletonCount(members, SKELETON_MEMBERS, MAX_SKELETON_MEMBERS)
  return (
    <SkeletonRegion scope={`membros:${groupId}`} label={label}>
      <div className={styles.root}>
        {canManage && requests > 0 && (
          <RequestsSkeleton count={Math.min(requests, MAX_SKELETON_REQUESTS)} />
        )}
        <p className={styles.hint}>
          <SkeletonText text="00 membros neste grupo" />
        </p>
        <ul className={styles.list}>
          {Array.from({ length: rows }, (_, index) => (
            <MemberRow
              key={index}
              avatar={AVATAR}
              info={<SkeletonText width={NAME_WIDTHS[index % NAME_WIDTHS.length]} />}
              action={
                canManage && index > 0 ? (
                  <ActionSkeleton variant="danger" label="Remover" />
                ) : undefined
              }
            />
          ))}
        </ul>
      </div>
    </SkeletonRegion>
  )
}
