import type { StandardSchemaV1 } from '@standard-schema/spec'
import { describe, expect, it } from 'vitest'
import { JOIN_REQUEST_INVALID_LINK } from './joinRequests'
import {
  CREATE_DOUBLE_FLAG_MSG,
  CREATE_EXACT_GE_WINNER_MSG,
  CREATE_POINTS_MSG,
  CREATE_REQUIRED_MSG,
  CREATE_SUM_ZERO_MSG,
  CREATE_VISIBILITY_MSG,
  createGroupSchema,
  createJoinRequestSchema,
  JOIN_REQUIRED_MSG,
  joinGroupSchema,
  mapCreateGroupError,
  mapCreateJoinRequestError,
  mapJoinGroupError,
  mapPatchGroupError,
  PATCH_DOUBLE_FLAG_MSG,
  PATCH_EMPTY_MSG,
  PATCH_JOIN_FLAG_MSG,
  PATCH_POINTS_MSG,
  patchGroupSchema,
} from './writeSchemas'

function issuesOf(
  schema: StandardSchemaV1,
  data: unknown,
): readonly StandardSchemaV1.Issue[] {
  const result = schema['~standard'].validate(data) as {
    issues?: readonly StandardSchemaV1.Issue[]
  }
  return result.issues ?? []
}

describe('mapCreateGroupError', () => {
  it('prioriza obrigatórios, regra do nome, pontuação, exato≥vencedor, soma zero e visibilidade', () => {
    expect(mapCreateGroupError({}, issuesOf(createGroupSchema, {}))).toBe(CREATE_REQUIRED_MSG)
    expect(
      mapCreateGroupError(
        { name: 'Grupo', competition_id: 'c', points_exact: 11 },
        issuesOf(createGroupSchema, { name: 'Grupo', competition_id: 'c', points_exact: 11 }),
      ),
    ).toBe(CREATE_POINTS_MSG)
    expect(
      mapCreateGroupError(
        { name: 'A', competition_id: 'c', points_exact: 11 },
        issuesOf(createGroupSchema, { name: 'A', competition_id: 'c', points_exact: 11 }),
      ),
    ).toBe('Nome deve ter entre 2 e 30 caracteres')
    expect(
      mapCreateGroupError(
        { name: 'Grupo', competition_id: 'c', predictions_visibility: 'x' },
        issuesOf(createGroupSchema, {
          name: 'Grupo',
          competition_id: 'c',
          predictions_visibility: 'x',
        }),
      ),
    ).toBe(CREATE_VISIBILITY_MSG)
    expect(
      mapCreateGroupError(
        { competition_id: 'c', points_exact: 11, predictions_visibility: 'x' },
        issuesOf(createGroupSchema, {
          competition_id: 'c',
          points_exact: 11,
          predictions_visibility: 'x',
        }),
      ),
    ).toBe(CREATE_REQUIRED_MSG)
    expect(
      mapCreateGroupError(
        {
          name: 'Grupo',
          competition_id: 'c',
          points_exact: 1,
          points_winner: 2,
          predictions_visibility: 'x',
        },
        issuesOf(createGroupSchema, {
          name: 'Grupo',
          competition_id: 'c',
          points_exact: 1,
          points_winner: 2,
          predictions_visibility: 'x',
        }),
      ),
    ).toBe(CREATE_EXACT_GE_WINNER_MSG)
    expect(
      mapCreateGroupError(
        {
          name: 'Grupo',
          competition_id: 'c',
          points_exact: 0,
          points_winner: 0,
          predictions_visibility: 'x',
        },
        issuesOf(createGroupSchema, {
          name: 'Grupo',
          competition_id: 'c',
          points_exact: 0,
          points_winner: 0,
          predictions_visibility: 'x',
        }),
      ),
    ).toBe(CREATE_SUM_ZERO_MSG)
  })

  it('rejeita double_match_enabled com tipo errado e aplica o padrão ligado', () => {
    expect(
      mapCreateGroupError(
        { name: 'Grupo', competition_id: 'c', double_match_enabled: 'sim' },
        issuesOf(createGroupSchema, {
          name: 'Grupo',
          competition_id: 'c',
          double_match_enabled: 'sim',
        }),
      ),
    ).toBe(CREATE_DOUBLE_FLAG_MSG)
    const defaults = createGroupSchema['~standard'].validate({
      name: 'Grupo',
      competition_id: 'c',
    }) as { value: { double_match_enabled: boolean } }
    expect(defaults.value.double_match_enabled).toBe(true)
    const off = createGroupSchema['~standard'].validate({
      name: 'Grupo',
      competition_id: 'c',
      double_match_enabled: false,
    }) as { value: { double_match_enabled: boolean } }
    expect(off.value.double_match_enabled).toBe(false)
  })
})

describe('mapJoinGroupError', () => {
  it('sempre devolve a mensagem de código obrigatório', () => {
    expect(mapJoinGroupError({}, issuesOf(joinGroupSchema, {}))).toBe(JOIN_REQUIRED_MSG)
    expect(
      mapJoinGroupError(
        { invite_code: 1 },
        issuesOf(joinGroupSchema, { invite_code: 1 }),
      ),
    ).toBe(JOIN_REQUIRED_MSG)
  })
})

describe('mapPatchGroupError', () => {
  it('prioriza pontuação, depois flags e corpo vazio', () => {
    expect(mapPatchGroupError({}, issuesOf(patchGroupSchema, {}))).toBe(PATCH_EMPTY_MSG)
    expect(
      mapPatchGroupError(
        { points_classified: 11 },
        issuesOf(patchGroupSchema, { points_classified: 11 }),
      ),
    ).toBe(PATCH_POINTS_MSG)
    expect(
      mapPatchGroupError(
        { join_requests_enabled: 'x' },
        issuesOf(patchGroupSchema, { join_requests_enabled: 'x' }),
      ),
    ).toBe(PATCH_JOIN_FLAG_MSG)
    expect(
      mapPatchGroupError(
        { double_match_enabled: 'x' },
        issuesOf(patchGroupSchema, { double_match_enabled: 'x' }),
      ),
    ).toBe(PATCH_DOUBLE_FLAG_MSG)
    expect(
      mapPatchGroupError(
        { points_classified: 11, join_requests_enabled: 'x' },
        issuesOf(patchGroupSchema, {
          points_classified: 11,
          join_requests_enabled: 'x',
        }),
      ),
    ).toBe(PATCH_POINTS_MSG)
  })
})

describe('mapCreateJoinRequestError', () => {
  it('devolve a mensagem de link inválido para o contrato do validateJson', () => {
    expect(mapCreateJoinRequestError({}, issuesOf(createJoinRequestSchema, 1))).toBe(
      JOIN_REQUEST_INVALID_LINK,
    )
  })
})
