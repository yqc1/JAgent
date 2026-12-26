<script setup lang="ts">
defineEmits<{ check: []; team: []; rule: [] }>()
</script>
<template>
  <div class="trip-hello">
    <h3>你好，我是小岚<span>。</span></h3>
    <p>这张报销单，想先看哪里？</p>
    <div class="trip-tiles">
      <button type="button" @click="$emit('check')">
        <b>核对单据</b
        ><svg class="trip-go" aria-hidden="true" viewBox="0 0 16 16"><path d="M3.5 12.5l9-9m-8 0h8v8" /></svg>
        <svg class="trip-bill" viewBox="0 0 108 80" fill="none" aria-hidden="true">
          <g transform="rotate(-11 61 49)">
            <path
              d="M18 13Q18 7 24 7H70Q76 7 76 13V68L69 63 61 68 54 63 47 68 39 63 32 68 25 63 18 68Z"
              fill="currentColor"
              opacity=".48"
            />
            <path
              d="M24 11Q24 5 30 5H76Q82 5 82 11V67L75 62 67 67 60 62 53 67 45 62 38 67 31 62 24 67Z"
              fill="var(--jg-drop-surface)"
              stroke="currentColor"
              stroke-width="1.6"
            />
            <path
              d="M34 17H54M34 25H68M34 34H44M34 45H58M34 51H50"
              stroke="currentColor"
              stroke-linecap="round"
              stroke-width="3"
              opacity=".64"
            />
          </g>
          <circle cx="78" cy="52" r="19" fill="currentColor" />
          <path
            d="m69 53 6 6 12-14"
            stroke="var(--jg-drop-surface)"
            stroke-width="4"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      </button>
      <button type="button" @click="$emit('team')">
        <b>组队复核</b
        ><svg class="trip-go" aria-hidden="true" viewBox="0 0 16 16"><path d="M3.5 12.5l9-9m-8 0h8v8" /></svg>
        <svg class="trip-talk" viewBox="0 0 108 80" fill="none" aria-hidden="true">
          <g transform="rotate(10 65 32)">
            <path
              d="M40 9H83C97 9 100 19 100 31S96 48 89 49L92 61 73 50H40Q24 50 24 30T40 9Z"
              fill="currentColor"
              opacity=".58"
            />
          </g>
          <g transform="rotate(-8 38 48)">
            <path
              d="M23 23H60Q76 23 76 43V47Q76 65 59 65H32L14 75 17 64Q6 61 6 47V40Q6 23 23 23Z"
              fill="currentColor"
              stroke="var(--trip-mintbg)"
              stroke-width="2"
            />
            <g fill="var(--jg-drop-surface)">
              <circle cx="27" cy="44" r="4" />
              <circle cx="41" cy="44" r="4" />
              <circle cx="55" cy="44" r="4" />
            </g>
          </g>
        </svg>
      </button>
    </div>
    <button class="trip-guide" type="button" @click="$emit('rule')">
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.8"
        stroke-linejoin="round"
      >
        <path
          d="M3 5C6 3.4 9 3.4 12 5C15 3.4 18 3.4 21 5V19C18 17.4 15 17.4 12 19C9 17.4 6 17.4 3 19ZM12 5V19"
        />
      </svg>
      超过 1,000 元有什么要求？
      <svg class="trip-go" aria-hidden="true" viewBox="0 0 16 16"><path d="M3.5 12.5l9-9m-8 0h8v8" /></svg>
    </button>
  </div>
</template>
<style scoped>
.trip-hello {
  --trip-mintbg: light-dark(#e6f4ef, #1e3935);
  width: min(100%, 440px);
  margin: auto;
  text-align: left;
  padding-block: 4px;
}
.trip-hello h3 {
  font-size: 26px;
  font-weight: 640;
  line-height: 1.4;
  letter-spacing: -0.9px;
}
.trip-hello h3 span {
  color: var(--jg-drop-accent);
}
.trip-hello p {
  font-size: 14px;
  color: var(--jg-drop-muted);
  margin-top: 4px;
  line-height: 1.78;
}
.trip-hello button {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 4px;
  cursor: pointer;
  border: 0;
  background: transparent;
  font: inherit;
}
.trip-tiles {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
  margin-top: 23px;
}
.trip-tiles button {
  position: relative;
  isolation: isolate;
  overflow: hidden;
  height: 114px;
  border-radius: 17px;
  padding: 15px;
  color: var(--jg-drop-accent);
  background: color-mix(in srgb, var(--jg-drop-accent) 10%, var(--jg-drop-surface));
}
.trip-tiles button b {
  font-size: 14px;
  font-weight: 600;
  color: var(--jg-drop-ink);
}
.trip-tiles button:nth-child(2) {
  color: light-dark(#37a589, #62bea8);
  background: var(--trip-mintbg);
}
.trip-hello .trip-go {
  color: var(--jg-drop-ink);
  width: 15px;
  height: 15px;
  margin-top: 2px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.35;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.trip-tiles button > svg:not(.trip-go) {
  position: absolute;
  width: 84px;
  bottom: 2px;
  right: 6px;
  transition: transform 0.22s ease;
  filter: drop-shadow(0 5px 5px #24364712);
}
.trip-tiles button:hover > svg:not(.trip-go) {
  transform: rotate(-5deg) translateY(-4px);
}
.trip-hello .trip-guide {
  display: flex;
  width: 100%;
  margin-top: 12px;
  min-height: 41px;
  align-items: center;
  justify-content: flex-start;
  gap: 10px;
  padding: 6px 5px;
  font-size: 13px;
  border-radius: 10px;
  color: light-dark(#424b5e, #cdd3e2);
}
.trip-guide:hover {
  background: var(--jg-base);
}
.trip-guide .trip-go {
  margin-left: auto;
  color: var(--jg-drop-muted);
}
.trip-guide svg:first-child {
  width: 17px;
  height: 17px;
  color: var(--jg-drop-accent);
}
@container jagent (max-width:310px) {
  .trip-hello h3 {
    font-size: 22px;
  }
  .trip-tiles button {
    padding: 12px 11px;
  }
}
</style>
