<script setup lang="ts">
import { useId } from 'vue'
const id = 'jg-bot-' + useId()
</script>
<template>
  <svg aria-hidden="true" class="jg-widget-robot" viewBox="0 0 80 80" fill="none" focusable="false">
    <defs>
      <linearGradient :id="id + '-shell'" x1="18" x2="56" y1="20" y2="65" gradientUnits="userSpaceOnUse">
        <stop stop-color="#fff" />
        <stop offset=".55" stop-color="#f6f8ff" />
        <stop offset=".86" stop-color="#dedfff" />
        <stop offset="1" stop-color="#aba1ef" />
      </linearGradient>
      <linearGradient :id="id + '-trim'" x1="37" y1="13" x2="44" y2="68" gradientUnits="userSpaceOnUse">
        <stop stop-color="#b9b4ff" />
        <stop offset=".4" stop-color="var(--jg-accent)" />
        <stop offset="1" stop-color="#4536b4" />
      </linearGradient>
      <linearGradient :id="id + '-screen'" x1="22" y1="28" x2="44" y2="61" gradientUnits="userSpaceOnUse">
        <stop stop-color="#484772" />
        <stop offset=".43" stop-color="#222244" />
        <stop offset="1" stop-color="#0f102b" />
      </linearGradient>
    </defs>
    <path d="m39 25 4-12" stroke="#918add" stroke-width="3.6" stroke-linecap="round" />
    <circle cx="44" cy="11" r="5.5" :fill="'url(#' + id + '-trim)'" stroke="#fff" stroke-width="1.5" />
    <circle cx="42.4" cy="9.3" r="1.6" fill="#fff" opacity=".88" />
    <g transform="rotate(-5 40 43)">
      <rect
        x="3"
        y="35"
        width="74"
        height="20"
        rx="9"
        :fill="'url(#' + id + '-trim)'"
        stroke="#e8e6ff"
        stroke-width="1.6"
      />
      <path
        d="M13 33C16 22 25 18 40 18s24 4 27 15q4 14 0 23C63 65 54 69 40 69S17 65 13 56q-4-9 0-23Z"
        :fill="'url(#' + id + '-shell)'"
        stroke="#fff"
        stroke-width="2"
      />
      <path d="M21 28c3-4 12-7 22-6" stroke="#fff" stroke-width="3" stroke-linecap="round" />
      <rect
        x="16"
        y="29"
        width="48"
        height="31"
        rx="14"
        :fill="'url(#' + id + '-screen)'"
        stroke="#b2b4ec"
        stroke-width="1.3"
      />
      <path
        d="M20 43c0-6 4-10 11-10h16"
        stroke="#cfcefe"
        stroke-opacity=".25"
        stroke-width="2"
        stroke-linecap="round"
      />
      <g class="jg-widget-eyes" fill="#8ef6ff">
        <rect x="27" y="38" width="6" height="11" rx="3" />
        <rect x="47" y="38" width="6" height="11" rx="3" />
      </g>
      <path d="M36.5 49Q40 53 43.5 49" stroke="#a4faff" stroke-width="2.1" stroke-linecap="round" />
      <path d="M23 50h4m26 0h4" stroke="#f29dd6" stroke-linecap="round" stroke-width="2" opacity=".85" />
    </g>
    <path
      d="M66 7c1.1 6.2 2 7.3 8 9-6 1.5-7 2.6-8 9-1.2-6.4-2-7.5-8-9 6-1.7 6.8-2.8 8-9Z"
      fill="#f3be4f"
      stroke="#fff"
      stroke-width="1.4"
      stroke-linejoin="round"
    />
  </svg>
</template>
