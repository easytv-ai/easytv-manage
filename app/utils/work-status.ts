import type { WorkStatus } from '~/types/easytv-admin'

const labels: Record<WorkStatus, string> = {
  [-1]: 'communityAudit.statusRejected',
  0: 'communityAudit.draft',
  1: 'common.onShelf',
  2: 'common.offShelf',
  3: 'common.pendingReview',
}

export function workStatusLabel(status: WorkStatus) {
  return labels[status]
}
