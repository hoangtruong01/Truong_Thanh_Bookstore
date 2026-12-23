<template>
  <!-- Account sections: scrollable chips on phones/tablets, underlined tabs from lg. -->
  <nav aria-label="Tài khoản của tôi" class="-mx-4 px-4 sm:mx-0 sm:px-0 lg:border-b lg:border-slate-200">
    <ul class="flex gap-2 overflow-x-auto scrollbar-none lg:gap-6 lg:overflow-visible">
      <li v-for="tab in ACCOUNT_TABS" :key="tab.key" class="flex-shrink-0">
        <router-link
          v-if="tab.to"
          :to="tab.to"
          :aria-current="isActive(tab) ? 'page' : undefined"
          :data-testid="`account-tab-${tab.key}`"
          :class="[baseClass, isActive(tab) ? activeClass : idleClass]"
        >
          {{ tab.label }}
        </router-link>
        <button
          v-else
          type="button"
          aria-haspopup="dialog"
          :data-testid="`account-tab-${tab.key}`"
          :class="[baseClass, idleClass]"
          @click="openProfile"
        >
          {{ tab.label }}
        </button>
      </li>
    </ul>
  </nav>
</template>

<script setup lang="ts">
import { inject } from 'vue'
import { useRoute } from 'vue-router'
import { ACCOUNT_TABS, OPEN_PROFILE_KEY, type AccountTab } from './accountNav'

const route = useRoute()
const openProfile = inject(OPEN_PROFILE_KEY, () => {})

function isActive(tab: AccountTab): boolean {
  return tab.routeNames.includes(String(route.name ?? ''))
}

const baseClass =
  'inline-flex items-center justify-center min-h-11 px-3 text-[13px] lg:text-sm font-bold whitespace-nowrap transition-colors cursor-pointer rounded-full border ' +
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#dc2626] focus-visible:ring-offset-2 ' +
  'lg:rounded-none lg:border-0 lg:border-b-2 lg:px-1 lg:-mb-px'
const activeClass = 'bg-red-50 border-red-200 text-[#dc2626] lg:bg-transparent lg:border-[#dc2626]'
const idleClass =
  'bg-white border-slate-200 text-slate-600 hover:text-slate-900 hover:border-slate-300 lg:bg-transparent lg:border-transparent'
</script>
