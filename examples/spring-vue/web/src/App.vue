<script setup lang="ts">
import {ref} from 'vue'
import {JAgentTeamReview, type RecordReference, type ReviewChange, type ReviewProjection} from '@jagent/vue'
import '@jagent/vue/style.css'

const record={panelId:'orders',recordId:'SO-207'}
const dock=ref('')
function patch(target:RecordReference, changes: readonly ReviewChange[], reverse=false){
  const [c] = changes
  if(target.panelId !== record.panelId || target.recordId!==record.recordId || changes.length!==1 ||
    c.field!=='dock' || !['Dock A','Dock C'].includes(c.after) || c.before!=='' ||
    dock.value!==(reverse ? c.after : c.before)) return false
  dock.value=reverse ? c.before : c.after
  return true
}
function fill(target:RecordReference,_:ReviewProjection,changes: readonly ReviewChange[]){
  return patch(target,changes)
}
</script>
<template>
  <main>
    <section>
      <div class="tag">RECEIVING DESK　/　SO-207</div>
      <h1>Where should this shipment go?</h1>
      <p>The loading ticket and the warehouse notice disagree. Check the originals, choose a dock and inspect the draft.</p>
      <label>Receiving dock
        <select v-model="dock"><option value="">Unassigned</option><option>Dock A</option><option>Dock C</option></select>
      </label>
      <small>Sample data · Editing this field never dispatches an order.</small>
    </section>
    <JAgentTeamReview :record="record" preset="delivery" title="Shipment review" locale="en"
      goal="Check both records before assigning SO-207 to a dock." :icons="['box','sheet','blocks']"
      :fill-draft="fill" :undo-draft="(ref, changes) => patch(ref, changes, true)" />
  </main>
</template>
<style scoped>
main{min-height:100dvh;display:grid;align-items:center;grid-template-columns:1fr minmax(380px,490px);gap:6vw;
  background:radial-gradient(ellipse at 70% 20%, #e0edff, transparent 55%),#f6f8fc;
  padding:48px max(5vw, calc((100vw - 1060px)/2));box-sizing:border-box;
  font:16px/1.6 system-ui,sans-serif;color:#142039;--jagent-accent:#2859d7}
section{max-width:490px}
.tag{font-size:12px;font-weight:650;letter-spacing:.12em;color:#2753bc}
h1{font-size:clamp(28px,4vw,52px);line-height:1.1;letter-spacing:-.04em;margin:18px 0}
p,small{color:#50617c}
label{display:grid;gap:6px;margin:24px 0 8px;font-weight:600;font-size:14px}
select{background:#fff;color:inherit;font:inherit;border:1px solid #cfdaef;border-radius:12px;padding:12px}
@media(max-width:800px){main{grid-template-columns:minmax(0,1fr);padding:28px 16px;align-content:center}section{max-width:100%}}
</style>
