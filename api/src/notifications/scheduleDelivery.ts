import { sendEmail, type EmailMessage } from './email'
import { mailjetCredentials, sendMailjetEmail } from './mailjet'
import {
  isDefinitiveResendRefusal,
  marksResendUnavailable,
  reminderFetchBudget,
  RESEND_FETCH_BUDGET,
} from './roundReminder'
import type { Env } from '../types'

type DeliveryEnv = Pick<Env, 'MAILJET_API_KEY' | 'MAILJET_API_SECRET' | 'REMINDER_FETCH_BUDGET'>

export class ScheduleDelivery {
  private readonly mailjet
  private remaining: number
  private subrequests = RESEND_FETCH_BUDGET
  private resendUnavailable = false
  private lastSend = 0

  constructor(
    env: DeliveryEnv,
    private readonly apiKey: string,
  ) {
    this.mailjet = mailjetCredentials(env.MAILJET_API_KEY, env.MAILJET_API_SECRET)
    this.remaining = reminderFetchBudget(env.REMINDER_FETCH_BUDGET)
  }

  async beforeClaim() {
    if (this.remaining < 1 || this.subrequests < (this.resendUnavailable ? 3 : 2)) return false
    const delay = this.lastSend + 550 - Date.now()
    if (delay > 0)
      await new Promise<void>((resolve) => {
        setTimeout(resolve, delay)
      })
    this.subrequests--
    return true
  }

  private countSend() {
    this.remaining--
    this.subrequests--
    this.lastSend = Date.now()
  }

  async deliver(
    message: EmailMessage & { idempotencyKey: string },
    fresh: boolean,
    reserve: () => Promise<unknown>,
  ) {
    const fallbackCredentials = fresh && this.mailjet
    if (!this.resendUnavailable || !fallbackCredentials) {
      this.countSend()
      try {
        await sendEmail(this.apiKey, message)
        return true
      } catch (error) {
        if (!fallbackCredentials || !isDefinitiveResendRefusal(error)) throw error
        if (this.remaining < 1 || this.subrequests < 2) throw error
        this.resendUnavailable = marksResendUnavailable(error)
      }
    }
    if (!fallbackCredentials) return false
    this.subrequests--
    if (!(await reserve())) return false
    this.countSend()
    await sendMailjetEmail(fallbackCredentials, message, message.idempotencyKey)
    return true
  }
}
