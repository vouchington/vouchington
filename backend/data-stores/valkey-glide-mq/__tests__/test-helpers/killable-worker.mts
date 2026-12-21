import { Worker, type Job, type WorkerOptions } from 'glide-mq'

process.once('message', ({ name, options }: { name: string; options: WorkerOptions }) => {
  const worker = new Worker(
    name,
    async (job: Job) => {
      process.send?.(job.id)
      await new Promise<never>(() => {})
    },
    options,
  )
  worker.on('error', err => {
    throw err
  })
})
