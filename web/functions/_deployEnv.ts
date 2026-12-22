/**
 * Variáveis do projeto Pages que separam a homologação da produção. Ausentes,
 * valem os valores da produção, então o projeto palpitae-web não precisa delas.
 */
export interface DeployEnv {
  API_URL?: string
  SITE_URL?: string
  COOKIE_PREFIX?: string
  COOKIE_DOMAIN?: string
}

export const PRODUCTION_API_URL = 'https://api.palpitae.com.br'
export const PRODUCTION_SITE_URL = 'https://palpitae.com.br'

function origin(value: string | undefined, fallback: string): string {
  return (value?.trim() || fallback).replace(/\/+$/, '')
}

export function apiBaseUrl(env?: DeployEnv): string {
  return origin(env?.API_URL, PRODUCTION_API_URL)
}

export function siteUrl(env?: DeployEnv): string {
  return origin(env?.SITE_URL, PRODUCTION_SITE_URL)
}

/** Mesmo contrato do `cookieName` da API (`api/src/auth/cookies.ts`). */
export function cookieName(env: DeployEnv | undefined, name: string): string {
  return `${env?.COOKIE_PREFIX ?? ''}${name}`
}
