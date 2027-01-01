// A file rather than inline JavaScript in report.sh, so the typecheck sees what it imports.
import sentry from '../../backend/modules/on-error/sentry.mts'

if (!sentry.isEnabled()) throw new Error('The backend SDK did not enable CI capture')
const id = sentry.captureException(new Error('Sentry Local CI capture probe'))
if (!(await sentry.flush(3000)))
  throw new Error('The backend SDK did not flush the CI capture probe')
console.log(id)
