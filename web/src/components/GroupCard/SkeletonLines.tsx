import { SkeletonText } from '../Skeleton'

export default function SkeletonLines({
  className,
  count,
  widths,
}: {
  className?: string
  count: number
  widths: string[]
}) {
  return (
    <p className={className}>
      {Array.from({ length: count }, (_, line) => (
        <span key={line}>
          {line > 0 && <br />}
          <SkeletonText width={widths[line % widths.length]} />
        </span>
      ))}
    </p>
  )
}
