import Link from 'next/link'
import {
  SMS_OPT_IN_DISCLOSURE,
  SMS_OPT_IN_DISCLOSURE_VERSION,
  SMS_OPT_IN_PRIVACY_PATH,
  SMS_OPT_IN_PROGRAM,
  SMS_OPT_IN_TERMS_PATH,
} from '@/lib/sms-opt-in-verification'
import { WEBSITE_COMPANY_NAME } from '@/lib/website-brand'

/** Public, provider-disabled page. It never accepts or stores a number. */
export default function SmsOptInPreparation() {
  return <main className="min-h-screen bg-background px-4 py-16 text-foreground sm:px-6">
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-widest text-radiant-gold">{WEBSITE_COMPANY_NAME}</p>
        <h1 className="mt-3 text-3xl font-semibold sm:text-4xl">SMS opt-in</h1>
        <p className="mt-3 text-base text-muted-foreground">You should know exactly what you are agreeing to before any text arrives. SMS verification is not available yet, so this page cannot enroll a number or start messages.</p>
      </div>
      <section aria-labelledby="sms-program" className="rounded-lg border border-silicon-slate/50 bg-background p-5">
        <h2 id="sms-program" className="text-lg font-semibold">Program and consent</h2>
        <p className="mt-2 text-sm text-muted-foreground">Program: {SMS_OPT_IN_PROGRAM}</p>
        <p className="mt-3 text-sm leading-6">{SMS_OPT_IN_DISCLOSURE}</p>
        <p className="mt-2 text-xs text-muted-foreground">Disclosure version: {SMS_OPT_IN_DISCLOSURE_VERSION}</p>
        <div className="mt-3 flex flex-wrap gap-4 text-sm">
          <Link className="underline underline-offset-4" href={SMS_OPT_IN_PRIVACY_PATH}>Privacy Policy</Link>
          <Link className="underline underline-offset-4" href={SMS_OPT_IN_TERMS_PATH}>SMS Terms</Link>
        </div>
      </section>
      <fieldset disabled aria-describedby="sms-verification-unavailable" className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-5">
        <legend className="px-1 text-lg font-semibold">Verification paused</legend>
        <p id="sms-verification-unavailable" className="mb-4 text-sm text-amber-900 dark:text-amber-100">No challenge can be sent or confirmed. These controls show the choices that will be required when verification is available.</p>
        <label className="block text-sm font-medium" htmlFor="sms-opt-in-phone">Mobile number</label>
        <input id="sms-opt-in-phone" type="tel" autoComplete="off" value="" readOnly className="mt-1 w-full rounded border border-silicon-slate/60 bg-background px-3 py-2" />
        <label className="mt-4 flex items-start gap-3 text-sm"><input type="checkbox" className="mt-1" /> <span>I control this mobile number.</span></label>
        <label className="mt-3 flex items-start gap-3 text-sm"><input type="checkbox" className="mt-1" /> <span>I separately choose to receive SMS under the disclosure above.</span></label>
        <button type="button" className="mt-5 rounded bg-silicon-slate px-4 py-2 text-sm text-white opacity-60">Verification unavailable</button>
      </fieldset>
      <p className="text-sm text-muted-foreground">Need to reach us now? <Link href="/#contact" className="underline underline-offset-4">Use the contact form</Link>. Its optional SMS checkbox records interest for review only. It does not verify your number or authorize a text.</p>
    </div>
  </main>
}
