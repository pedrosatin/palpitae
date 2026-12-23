import { useEffect } from 'react'
import { writeVisitShape, type VisitShape } from '../../lib/visitShape'

export default function RememberShape({ scope, shape }: { scope: string; shape: VisitShape }) {
  const serialized = JSON.stringify(shape)
  useEffect(() => {
    writeVisitShape(scope, JSON.parse(serialized) as VisitShape)
  }, [scope, serialized])
  return null
}
