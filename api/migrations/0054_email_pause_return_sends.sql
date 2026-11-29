-- Reserva de envio do lembrete de retorno da pausa (um e-mail por usuário por
-- semana BRT de reinício). A semana é a segunda-feira America/Sao_Paulo do
-- primeiro jogo após um gap ≥21 dias no calendário da competição.
CREATE TABLE IF NOT EXISTS email_pause_return_sends (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  return_week TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, return_week)
);
