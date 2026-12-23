<template>
  <div class="min-h-screen flex flex-col bg-slate-50" :class="BOTTOM_PADDING[bottomBar]">
    <SiteHeader
      :categories="allCategories"
      :is-dark-mode="isDarkMode"
      :current-locale="currentLocale"
      @open-profile="showProfile = true"
      @toggle-dark-mode="toggleDarkMode"
      @change-locale="changeLocale"
    />

    <!-- Main Content Area -->
    <main class="flex-grow">
      <router-view />
    </main>

    <SiteFooter />

    <!-- Profile Modal -->
    <ProfileModal :is-open="showProfile" @close="showProfile = false" />

    <!-- Phones: bottom tab bar (pages with their own bottom bar hide it) -->
    <BottomTabBar v-if="bottomBar === 'tab-bar'" />

    <!-- FAQ Chatbot Widget (kept above whichever bottom bar is shown on phones) -->
    <ChatWidget :offset="bottomBar" />

    <!-- Website Opening Entry Ad Popup -->
    <EntryAdPopup />
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, onUnmounted, computed, defineAsyncComponent, provide } from "vue";
import { useI18n } from "vue-i18n";
import { useRoute } from "vue-router";
import { categoryService } from "@/services/category.service";
import type { Category } from "@/types";
import ProfileModal from "@/components/ProfileModal.vue";
import SiteHeader from "@/components/customer/layout/SiteHeader.vue";
import SiteFooter from "@/components/customer/layout/SiteFooter.vue";
import BottomTabBar from "@/components/customer/layout/BottomTabBar.vue";
import { OPEN_PROFILE_KEY } from "@/components/customer/account/accountNav";

// PERF: widget chat và popup quảng cáo không cần cho lần hiển thị đầu → tách chunk, tải sau.
const ChatWidget = defineAsyncComponent(() => import("@/components/ChatWidget.vue"));
const EntryAdPopup = defineAsyncComponent(() => import("@/components/EntryAdPopup.vue"));

const showProfile = ref(false);
const allCategories = ref<Category[]>([]);

// Account tabs ("Thông tin") open the same profile modal as the header menu.
provide(OPEN_PROFILE_KEY, () => {
  showProfile.value = true;
});

// Phones (below md): which bar is pinned to the bottom. Product detail has its own buy bar,
// checkout keeps the whole screen for the form.
type BottomBar = "none" | "tab-bar" | "buy-bar";
const route = useRoute();
const bottomBar = computed<BottomBar>(() => {
  const name = String(route.name ?? "");
  if (name === "ProductDetail") return "buy-bar";
  if (name === "Checkout") return "none";
  return "tab-bar";
});
/** Reserve room below the footer so a pinned bar never covers content. */
const BOTTOM_PADDING: Record<BottomBar, string> = {
  none: "",
  "tab-bar": "max-md:pb-[calc(3.5rem+env(safe-area-inset-bottom))]",
  "buy-bar": "max-md:pb-[calc(4.75rem+env(safe-area-inset-bottom))]",
};

// Locale
const { locale } = useI18n();
const currentLocale = computed(() => locale.value);

function changeLocale(lang: "vi" | "en") {
  locale.value = lang;
  localStorage.setItem("lang", lang);
  document.documentElement.setAttribute("lang", lang);
}

// Dark Mode logic
const isDarkMode = ref(localStorage.getItem("theme") === "dark");
function toggleDarkMode() {
  isDarkMode.value = !isDarkMode.value;
  if (isDarkMode.value) {
    document.documentElement.classList.add("dark");
    localStorage.setItem("theme", "dark");
  } else {
    document.documentElement.classList.remove("dark");
    localStorage.setItem("theme", "light");
  }
}

// Cross-tab theme and language synchronization
function handleStorageChange(event: StorageEvent) {
  if (event.key === "theme") {
    const isDark = event.newValue === "dark";
    isDarkMode.value = isDark;
    document.documentElement.classList.toggle("dark", isDark);
  } else if (event.key === "lang") {
    const newLang = (event.newValue || "vi") as "vi" | "en";
    locale.value = newLang;
    document.documentElement.setAttribute("lang", newLang);
  }
}

async function loadCategories() {
  try {
    const res: any = await categoryService.getAll();
    const raw = res.data?.data || res.data;
    allCategories.value = Array.isArray(raw) ? raw : [];
  } catch {
    allCategories.value = [];
  }
}

onMounted(() => {
  // Initialize theme & language states from localStorage on mount
  isDarkMode.value = localStorage.getItem("theme") === "dark";
  document.documentElement.classList.toggle("dark", isDarkMode.value);

  locale.value = (localStorage.getItem("lang") || "vi") as "vi" | "en";
  document.documentElement.setAttribute("lang", locale.value);

  // Sync state reactively across open tabs/windows
  window.addEventListener("storage", handleStorageChange);

  loadCategories();
});

onUnmounted(() => {
  window.removeEventListener("storage", handleStorageChange);
});
</script>
