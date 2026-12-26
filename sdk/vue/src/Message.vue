<script setup lang="ts">
import Icon from './Icon.vue'
defineProps<{ error?: string; loading?: boolean; empty?: string; onRetry?: () => void }>()
</script>
<template>
  <div v-if="error" role="alert" class="jg-alert">
    <Icon name="info" /><span>{{ error }}</span>
    <button v-if="onRetry" type="button" class="jg-btn jg-soft" @click="onRetry()">重试</button>
  </div>
  <div v-else-if="loading" role="status" class="jg-placeholder"><span class="jg-pulse"></span>正在加载…</div>
  <div v-else-if="empty" class="jg-placeholder">{{ empty }}</div>
</template>
