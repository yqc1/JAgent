<script setup lang="ts">
import { glyphs } from '../../shared/glyphs'
defineProps<{ name: string; size?: number }>()
</script>
<template>
  <svg
    class="jg-icon"
    aria-hidden="true"
    :width="size ?? 17"
    :height="size ?? 17"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-linecap="round"
    stroke-linejoin="round"
    stroke-width="1.75"
  >
    <path :d="glyphs[name]" />
  </svg>
</template>
