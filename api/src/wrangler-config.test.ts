/// <reference types="vite/client" />

import { describe, expect, it } from 'vitest'
import deployWorkflow from '../../.github/workflows/deploy-api.yml?raw'
import deployHomologWorkflow from '../../.github/workflows/deploy-homolog.yml?raw'
import deployWebWorkflow from '../../.github/workflows/deploy-web.yml?raw'
import packageJsonFile from '../package.json'
import wranglerToml from '../wrangler.toml?raw'
import {
  CLOUDFLARE_FREE_CRON_LIMIT,
  CRONS_USED_BY_OTHER_WORKERS,
  DAILY_EXPORT_CRON,
  FIXTURE_DISCOVERY_CRON,
  MAX_API_CRON_TRIGGERS,
  POLLER_AND_DRAIN_CRON,
  PROVIDER_WORK_DRAIN_MINUTES,
  RESULT_POLLER_MINUTES,
  ROUND_REMINDER_CRON,
  SCHEDULED_CRONS,
} from './crons'

type PackageJson = {
  scripts?: Record<string, string>
  devDependencies?: Record<string, string>
}

function isAtLeastVersion(version: string, minimum: [number, number, number]) {
  const match = version.match(/(\d+)\.(\d+)\.(\d+)/)
  if (!match) {
    throw new Error(`Invalid version: ${version}`)
  }

  const parsed = match.slice(1).map(Number) as [number, number, number]

  for (let index = 0; index < minimum.length; index += 1) {
    if (parsed[index] > minimum[index]) {
      return true
    }

    if (parsed[index] < minimum[index]) {
      return false
    }
  }

  return true
}

const [production, homolog = ''] = wranglerToml.split(/^\[env\.homolog\]$/m)

describe('wrangler api config', () => {
  it('pins the api wrangler config for dev and deploy', () => {
    const packageJson = packageJsonFile as PackageJson

    expect(packageJson.scripts?.dev).toContain('--config ./wrangler.toml')
    expect(packageJson.scripts?.dev).toContain('--port 8787')
    expect(packageJson.scripts?.deploy).toContain('--config ./wrangler.toml')
  })

  it('uses a wrangler version that is known to serve the api routes locally', () => {
    const packageJson = packageJsonFile as PackageJson
    const wranglerVersion = packageJson.devDependencies?.wrangler

    expect(wranglerVersion).toBeDefined()
    expect(isAtLeastVersion(wranglerVersion!, [4, 100, 0])).toBe(true)
  })

  it('pins the api wrangler config for remote migrations in ci', () => {
    expect(deployWorkflow).toContain(
      'npx wrangler d1 migrations apply palpitae --remote --config ./wrangler.toml',
    )
  })

  it('declara no wrangler.toml os mesmos crons que o handler scheduled conhece', () => {
    const declared = wranglerToml.match(/^crons = (\[.*\])$/m)?.[1]

    expect(declared).toBeDefined()
    expect((JSON.parse(declared!) as string[]).sort()).toEqual([...SCHEDULED_CRONS].sort())
  })

  it('declara o FRONTEND_WORKER_ZONE com o projeto que o deploy do front publica', () => {
    const project = deployWebWorkflow.match(/wrangler pages deploy\b.*--project-name=(\S+)/)?.[1]

    expect(project).toBeDefined()
    expect(wranglerToml).toMatch(
      new RegExp(`^FRONTEND_WORKER_ZONE = "${project}\\.pages\\.dev"$`, 'm'),
    )
  })

  it('desliga o workers.dev e as previews, para a API ter um único host público', () => {
    expect(production).toMatch(/^workers_dev = false$/m)
    expect(production).toMatch(/^preview_urls = false$/m)
    expect(homolog).toMatch(/^workers_dev = false$/m)
    expect(homolog).toMatch(/^preview_urls = false$/m)
  })

  it('só existe o ambiente homolog além da produção', () => {
    const envs = [...wranglerToml.matchAll(/^\[env\.([a-z]+)\]$/gm)].map((match) => match[1])
    expect(envs).toEqual(['homolog'])
  })

  describe('[env.homolog]', () => {
    it('usa Worker, D1, AE e host próprios, sem nenhum recurso da produção', () => {
      expect(homolog).toMatch(/^name = "palpitae-api-homolog"$/m)
      expect(homolog).toMatch(/^database_name = "palpitae-homolog"$/m)
      expect(homolog).toMatch(/^dataset = "palpitae_events_homolog"$/m)
      expect(homolog).not.toContain('ffd7a7ed-3434-4db8-a505-b74c1cf79d6a')
      expect(homolog).not.toMatch(/"palpitae-events"|"palpitae_events"|"palpitae"$/m)
      expect(homolog).not.toMatch(/r2_buckets/)
    })

    it('não declara rota: o token do CI não escreve rotas na zona, e o domínio já existe', () => {
      expect(homolog).not.toMatch(/^routes\s*=/m)
    })

    it('redeclara as vars, porque o Wrangler não as herda', () => {
      for (const line of [
        'BASE_URL = "https://api.homolog.palpitae.com.br"',
        'FRONTEND_URL = "https://homolog.palpitae.com.br"',
        'COOKIE_PREFIX = "homolog_"',
        'OFFLINE_MODE = "1"',
        'NOINDEX = "1"',
        'RESULT_OVERDUE_ALERT = "0"',
      ]) {
        expect(homolog).toMatch(new RegExp(`^${line.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'm'))
      }
    })

    it('não declara cron: os 5 do plano Free já estão em uso', () => {
      expect(homolog).toMatch(/^\[env\.homolog\.triggers\]\ncrons = \[\]$/m)
    })

    it('o FRONTEND_WORKER_ZONE é o projeto Pages que o deploy da homologação publica', () => {
      const project = deployHomologWorkflow.match(
        /wrangler pages deploy\b.*--project-name=(\S+)/,
      )?.[1]

      expect(project).toBe('palpitae-web-homolog')
      expect(homolog).toMatch(new RegExp(`^FRONTEND_WORKER_ZONE = "${project}\\.pages\\.dev"$`, 'm'))
    })

    it('o workflow da homologação nomeia o D1 e o env homolog em todo comando do wrangler', () => {
      const commands = deployHomologWorkflow
        .split('\n')
        .filter((line) => /run: npx wrangler (d1|deploy)/.test(line))

      expect(commands).toHaveLength(2)
      for (const command of commands) {
        expect(command).toContain('--env homolog')
        expect(command).toContain('--config ./wrangler.toml')
      }
      expect(commands[0]).toContain('migrations apply palpitae-homolog --remote')
      expect(deployHomologWorkflow).not.toMatch(/--project-name=palpitae-web\s/)
    })

    // Os dois ambientes têm um deploy só em andamento: duas branches publicando
    // na homologação se sobrescreveriam, e a dev nunca pode publicar na produção.
    it('a homologação publica só o push na dev, e a produção só o push na main', () => {
      const pushBranches = (workflow: string) =>
        workflow.match(/^ {2}push:\n {4}branches:\n((?: {6}- .+\n)+)/m)?.[1]
          .split('\n')
          .filter(Boolean)
          .map((line) => line.replace(/^ {6}- /, '').replace(/^'(.*)'$/, '$1'))

      expect(pushBranches(deployHomologWorkflow)).toEqual(['dev'])
      expect(pushBranches(deployWorkflow)).toEqual(['main'])
      expect(pushBranches(deployWebWorkflow)).toEqual(['main'])
    })
  })

  const declaredCrons = () => {
    const declared = wranglerToml.match(/^crons = (\[.*\])$/m)?.[1]
    expect(declared).toBeDefined()
    return JSON.parse(declared!) as string[]
  }
  const minutes = (cron: string) => cron.split(' ')[0].split(',').map(Number)

  it('declara exatamente os 4 crons esperados, sem nenhum desconhecido', () => {
    expect([...declaredCrons()].sort()).toEqual(
      [
        POLLER_AND_DRAIN_CRON,
        DAILY_EXPORT_CRON,
        ROUND_REMINDER_CRON,
        FIXTURE_DISCOVERY_CRON,
      ].sort(),
    )
    expect(POLLER_AND_DRAIN_CRON).toBe('0,5,10,20,25,30,35,40,50,55 * * * *')
    expect(DAILY_EXPORT_CRON).toBe('5 0 * * *')
    expect(ROUND_REMINDER_CRON).toBe('0 10 * * *')
    expect(FIXTURE_DISCOVERY_CRON).toBe('15 * * * *')
  })

  it('não passa do limite de cron triggers do plano Free da Cloudflare (erro 10072)', () => {
    expect(CLOUDFLARE_FREE_CRON_LIMIT).toBe(5)
    expect(CRONS_USED_BY_OTHER_WORKERS).toBe(1)
    expect(MAX_API_CRON_TRIGGERS).toBe(4)
    expect(declaredCrons()).toHaveLength(4)
    expect(declaredCrons().length + CRONS_USED_BY_OTHER_WORKERS).toBeLessThanOrEqual(
      CLOUDFLARE_FREE_CRON_LIMIT,
    )
    expect(SCHEDULED_CRONS).toHaveLength(MAX_API_CRON_TRIGGERS)
    expect(new Set(declaredCrons()).size).toBe(declaredCrons().length)
  })

  it('o trigger fundido é a união ordenada dos minutos do poller e do dreno', () => {
    const union = [...RESULT_POLLER_MINUTES, ...PROVIDER_WORK_DRAIN_MINUTES].sort((a, b) => a - b)

    expect(minutes(POLLER_AND_DRAIN_CRON)).toEqual(union)
    expect(POLLER_AND_DRAIN_CRON.split(' ').slice(1)).toEqual(['*', '*', '*', '*'])
  })

  it('o poller roda nos minutos 0 e 30 e o dreno nunca nesses minutos', () => {
    expect([...RESULT_POLLER_MINUTES]).toEqual([0, 30])
    for (const minute of PROVIDER_WORK_DRAIN_MINUTES) {
      expect(RESULT_POLLER_MINUTES).not.toContain(minute)
    }
  })

  it('o dreno roda a cada 5 a 10 min e não ocupa o minuto 15 da descoberta', () => {
    const drain = [...PROVIDER_WORK_DRAIN_MINUTES]
    const gaps = drain.map((minute, i) => (drain[(i + 1) % drain.length] - minute + 60) % 60)

    expect(Math.max(...gaps)).toBeLessThanOrEqual(10)
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(5)
    expect(minutes(POLLER_AND_DRAIN_CRON)).not.toContain(minutes(FIXTURE_DISCOVERY_CRON)[0])
  })

  it('o crons.ts não guarda mais o cron separado do dreno', async () => {
    const crons = (await import('./crons')) as Record<string, unknown>

    expect(crons.PROVIDER_WORK_DRAIN_CRON).toBeUndefined()
    expect(crons.RESULT_POLLER_CRON).toBeUndefined()
    expect(wranglerToml).not.toContain('5,10,20,25,35,40,50,55 * * * *')
    expect(wranglerToml).not.toContain('"0,30 * * * *"')
  })
})
