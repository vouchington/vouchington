import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { EmbeddingCalibration } from '@/components/evals/embedding-calibration'

const meta = {
  title: 'Admin/Embedding calibration',
  component: EmbeddingCalibration,
} satisfies Meta<typeof EmbeddingCalibration>

export default meta
export const ChooseUseCase: StoryObj<typeof meta> = {}
