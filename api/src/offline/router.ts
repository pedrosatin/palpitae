import { Hono } from 'hono'
import { sameSecret } from '../security/limits'
import type { AppContext } from '../types'
import { isOfflineMode } from './mode'
import { runOfflineTick } from './tick'

/**
 * Dispara à mão o tick offline: a homologação não tem Cron Trigger, porque a
 * conta grátis já usa os 5 que o plano permite (ver crons.ts). Fora do modo
 * offline, ou sem o token configurado, a rota responde 404 como se não existisse.
 */
export const offlineRouter = new Hono<AppContext>()

offlineRouter.post('/tick', async (c) => {
  const expected = c.env.OFFLINE_TICK_TOKEN
  if (!isOfflineMode(c.env) || !expected) return c.json({ error: 'Not Found' }, 404)

  const provided = c.req.header('Authorization')?.replace(/^Bearer\s+/i, '') ?? ''
  if (!provided || !(await sameSecret(provided, expected))) {
    return c.json({ error: 'Unauthorized' }, 401)
  }

  return c.json(await runOfflineTick(c.env.DB, c.env.AE))
})
