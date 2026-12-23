<template>
  <div
    class="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-4 text-sm text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200"
    role="status"
    data-test="no-profile"
  >
    <p class="font-bold">Bạn chưa có hồ sơ nhân viên, liên hệ quản lý</p>
    <p v-if="!compact" class="mt-1 text-xs text-amber-700 dark:text-amber-300">
      Chấm công, xin nghỉ và đăng ký tăng ca chỉ dùng được khi quản lý đã tạo hồ sơ nhân viên gắn với tài khoản của bạn.
    </p>
  </div>
</template>

<script setup lang="ts">
withDefaults(defineProps<{ compact?: boolean }>(), { compact: false })
</script>
