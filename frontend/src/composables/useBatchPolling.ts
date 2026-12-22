import { ref, onUnmounted, getCurrentInstance } from 'vue'
import { debtReminderService } from '@/services/debt-reminder.service'
import type { BatchDetail } from '@/types/debt-reminder'

export interface BatchPollingOptions {
  intervalMs?: number
  maxDurationMs?: number
  /** Called after every successful fetch (e.g. to refresh the debtor table). */
  onUpdate?: (batch: BatchDetail) => void
  /** Called once when polling stops because nothing is QUEUED any more or time ran out. */
  onSettled?: (batch: BatchDetail | null, reason: 'done' | 'timeout') => void
}

/**
 * Sending goes through an outbox, so the batch is polled until no item is QUEUED,
 * ~2 minutes have passed, or the component unmounts.
 */
export function useBatchPolling(options: BatchPollingOptions = {}) {
  const intervalMs = options.intervalMs ?? 3000
  const maxDurationMs = options.maxDurationMs ?? 120_000

  const batch = ref<BatchDetail | null>(null)
  const polling = ref(false)
  const timedOut = ref(false)
  let timer: ReturnType<typeof setTimeout> | undefined
  let startedAt = 0
  let currentId: string | null = null

  function stop() {
    if (timer) clearTimeout(timer)
    timer = undefined
    polling.value = false
    currentId = null
  }

  async function tick(batchId: string) {
    if (currentId !== batchId) return
    try {
      const data = await debtReminderService.getBatch(batchId)
      if (currentId !== batchId) return
      batch.value = data
      options.onUpdate?.(data)
      const queued = (data.items || []).some((i) => i.status === 'QUEUED')
      if (!queued) {
        stop()
        options.onSettled?.(data, 'done')
        return
      }
    } catch {
      // Transient errors: keep polling until the time limit.
    }
    if (currentId !== batchId) return
    if (Date.now() - startedAt >= maxDurationMs) {
      stop()
      timedOut.value = true
      options.onSettled?.(batch.value, 'timeout')
      return
    }
    timer = setTimeout(() => tick(batchId), intervalMs)
  }

  function start(batchId: string) {
    stop()
    currentId = batchId
    startedAt = Date.now()
    timedOut.value = false
    polling.value = true
    timer = setTimeout(() => tick(batchId), intervalMs)
  }

  /** Fetch once now (e.g. after a retry) and keep polling if something is queued again. */
  function restart(batchId: string) {
    stop()
    currentId = batchId
    startedAt = Date.now()
    timedOut.value = false
    polling.value = true
    void tick(batchId)
  }

  if (getCurrentInstance()) onUnmounted(stop)

  return { batch, polling, timedOut, start, restart, stop }
}
