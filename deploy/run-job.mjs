// Uncaught RPC errors can include the endpoint and complete request body.
// The timer needs the exit status, not the exception payload.
const name = process.argv[2]
try {
  if (name === 'topup') await import('./topup.mjs')
  else if (name === 'report') await import('./relay-report.mjs')
  else throw Error('Unknown job')
} catch {
  console.error('Scheduled job failed. Check configuration and provider availability.')
  process.exitCode = 1
}
