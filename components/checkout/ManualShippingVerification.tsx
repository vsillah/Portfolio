const supportHref = 'mailto:vambah@amadutown.com?subject=Shipping%20address%20verification'

export default function ManualShippingVerification() {
  return (
    <p id="shipping-payment-gate" className="mt-3 text-sm text-amber-200" role="status">
      Validate and accept your address to continue. If verification is unavailable,{' '}
      <a href={supportHref} className="underline underline-offset-2">
        email support to arrange manual verification
      </a>
      . Payment remains paused until verification is complete.
    </p>
  )
}
