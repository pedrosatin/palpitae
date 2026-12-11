/**
 * Faixa do ambiente de homologação. O CSS vem de `/homolog.css`, que só o build
 * da homologação grava: num módulo CSS ele entraria no `<style>` prerenderizado
 * da produção e mudaria o hash do CSP.
 */
export default function HomologBanner({ enabled = true }: { enabled?: boolean }) {
  if (!enabled) return null
  return (
    <>
      <link rel="stylesheet" href="/homolog.css" precedence="default" />
      <p className="homolog-banner" data-testid="homolog-banner">
        HOMOLOGAÇÃO · dados fictícios
      </p>
    </>
  )
}
