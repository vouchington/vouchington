import { Worker, type WorkerOptions } from 'glide-mq'

process.once('message', ({ name, options }: { name: string; options: WorkerOptions }) => {
  const worker = new Worker(
    name,
    async job => {
      process.send?.(job.id)
      await new Promise<never>(() => {})
    },
    options,
  )
  worker.on('error', err => {
    throw err
  })
})
