<script setup>
import { t } from "../i18n.js";

import {
  computed,
  defineAsyncComponent,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
} from "vue";
import { api, apiUrl, pdfBlob, documentUrl } from "../api.js";
import { statuses, timestamp } from "../request-display.js";
import SavePdf from "./SavePdf.vue";
const PdfPreview = defineAsyncComponent(() => import("./PdfPreview.vue"));

const props = defineProps({
  request: { type: Object, required: true },
  role: String,
  busy: Boolean,
  signatureVersion: String,
});
const emit = defineEmits(["decision", "retry", "withdraw", "close"]);
const opinion = ref("");
const dialog = ref(null);
const preview = ref(null);
const preparedOpinion = ref(null);
const pendingReview = computed(
  () => props.role === "counselor" && props.request.status === "pending",
);
const canWithdraw = computed(
  () =>
    (props.role === "student" && props.request.status === "pending") ||
    (props.role === "counselor" && props.request.status === "approved"),
);
const previewUrls = ref([]);
const previewBlobs = ref([]);
const transfer = ref(null);
let previewController;
function transferProgress(generation, index, count) {
  return (progress) => {
    if (generation === previewGeneration)
      transfer.value = { ...progress, index: index + 1, count };
  };
}
const previewBusy = ref(false);
const previewError = ref("");
const selected = ref(0);
const seen = ref(new Set());
const confirmed = ref(false);
const viewingDocument = ref(null);
const withdrawalDialog = ref(null);
const withdrawalReason = ref("");
let previewGeneration = 0;
const hasCurrentPreview = computed(
  () =>
    preview.value &&
    preparedOpinion.value === opinion.value.trim() &&
    !viewingDocument.value,
);
const canApprove = computed(
  () =>
    pendingReview.value &&
    !props.busy &&
    props.signatureVersion &&
    hasCurrentPreview.value &&
    confirmed.value,
);
const approvalHint = computed(() => {
  if (props.busy) return t("正在提交审批…");
  if (!props.signatureVersion) return t("请先保存个人签名。");
  if (!preview.value && previewBusy.value) return t("正在准备审批预览…");
  if (!preview.value) return t("请先加载审批预览，再勾选确认。");
  if (!hasCurrentPreview.value) return t("请先更新审批预览，再勾选确认。");
  return t("请先勾选确认。");
});
function clearPreview() {
  previewGeneration++;
  previewController?.abort();
  previewBusy.value = false;
  transfer.value = null;
  previewBlobs.value = [];
  previewUrls.value.forEach((url) => URL.revokeObjectURL(url));
  previewUrls.value = [];
  preview.value = null;
  viewingDocument.value = null;
  confirmed.value = false;
  seen.value = new Set();
}
watch(opinion, () => {
  confirmed.value = false;
});
watch(
  () => props.signatureVersion,
  () => {
    clearPreview();
  },
);
onMounted(() => {
  if (!dialog.value.open) dialog.value.showModal();
  if (pendingReview.value && props.signatureVersion) openPreview();
  else if (props.request.documents.length)
    viewDocument(props.request.documents[0]);
});
onBeforeUnmount(clearPreview);
watch(
  () => props.request.status,
  () => {
    clearPreview();
    dialog.value?.close();
    withdrawalDialog.value?.close();
  },
);
async function openPreview() {
  if (previewBusy.value) return;
  clearPreview();
  const generation = previewGeneration;
  const controller = new AbortController();
  previewController = controller;
  previewError.value = "";
  previewBusy.value = true;
  selected.value = 0;
  if (!dialog.value.open) dialog.value.showModal();
  const urls = [];
  const blobs = [];
  try {
    const sentOpinion = opinion.value.trim();
    const result = await api(`requests/${props.request.id}/preview`, {
      opinion: sentOpinion,
    });
    if (generation !== previewGeneration) return;
    // Approval depends on this server snapshot, never on browser PDF rendering.
    preview.value = result;
    preparedOpinion.value = sentOpinion;
    for (let i = 0; i < result.count; i++) {
      const file = await pdfBlob(`previews/${result.id}/${i}`, {
        signal: controller.signal,
        onProgress: transferProgress(generation, i, result.count),
      });
      urls.push(file.url);
      blobs.push(file.blob);
    }
    if (generation !== previewGeneration) {
      urls.forEach((url) => URL.revokeObjectURL(url));
      return;
    }
    previewUrls.value = urls;
    previewBlobs.value = blobs;
    seen.value = new Set();
  } catch (error) {
    urls.forEach((url) => URL.revokeObjectURL(url));
    if (generation === previewGeneration && error.name !== "AbortError")
      previewError.value = error.message;
  } finally {
    if (generation === previewGeneration) previewBusy.value = false;
  }
}
function choosePreview(index) {
  selected.value = index;
}
function rendered(url) {
  const index = previewUrls.value.indexOf(url);
  if (index >= 0) seen.value = new Set([...seen.value, index]);
}
async function viewDocument(document) {
  if (previewBusy.value) return;
  clearPreview();
  const generation = previewGeneration;
  const controller = new AbortController();
  previewController = controller;
  viewingDocument.value = document;
  previewError.value = "";
  previewBusy.value = true;
  selected.value = 0;
  if (!dialog.value.open) dialog.value.showModal();
  try {
    const { url, blob } = await pdfBlob(`documents/${document.id}`, {
      signal: controller.signal,
      onProgress: transferProgress(generation, 0, 1),
    });
    if (generation !== previewGeneration) {
      URL.revokeObjectURL(url);
      return;
    }
    previewUrls.value = [url];
    previewBlobs.value = [blob];
  } catch (error) {
    if (generation === previewGeneration && error.name !== "AbortError")
      previewError.value = error.message;
  } finally {
    if (generation === previewGeneration) previewBusy.value = false;
  }
}
function approve() {
  if (!canApprove.value) return;
  emit("decision", {
    id: props.request.id,
    outcome: "approved",
    opinion: opinion.value,
    preview_id: preview.value.id,
  });
}
const fileStatuses = {
  not_started: t("等待审批"),
  generating: t("文件生成中"),
  ready: t("文件已生成"),
  failed: t("审批已通过，文件生成失败"),
  cancelled: t("已撤回，不能继续操作"),
};
</script>

<template>
  <dialog
    ref="dialog"
    class="preview-dialog request-dialog"
    aria-labelledby="request-detail-title"
    @close="
      clearPreview();
      emit('close');
    "
  >
    <div class="dialog-header">
      <h2 id="request-detail-title">
        {{ pendingReview ? t("请假条审批预览") : t("请假申请详情") }}
        <span class="status" :class="request.status">{{
          statuses[request.status]
        }}</span>
      </h2>
      <button
        class="light"
        :aria-label="t('关闭详情')"
        :disabled="busy"
        @click="dialog.close()"
      >
        {{ t("关闭") }}
      </button>
    </div>
    <div class="dialog-body request-detail-body">
      <section class="request-metadata">
        <h3>
          {{ request.student.name }} · {{ request.student.student_number }}
        </h3>
        <p>
          {{ request.student.class_name || t("历史班级记录") }} ·
          {{ request.student.major }}
        </p>
        <p v-if="!request.items.length">
          {{
            t("{p0} 至 {p1}（历史起止日期申请）", {
              p0: request.starts,
              p1: request.ends,
            })
          }}
        </p>
        <p>
          <strong>{{ t("请假原因：") }}</strong
          >{{ request.reason }}
        </p>
        <ol>
          <li v-for="(item, index) in request.items" :key="index">
            {{ item.day }} · {{ item.time }}<br />{{ item.title }}
          </li>
        </ol>
        <p>
          {{
            t("生成方式：{p0}", {
              p0: request.layout === "combined" ? t("合并生成") : t("分别生成"),
            })
          }}
        </p>
        <p>{{ t("提交时间：{p0}", { p0: timestamp(request.created) }) }}</p>
        <p v-if="request.approval">
          {{
            t("审批人：{p0} · {p1}", {
              p0: request.approval.approver,
              p1: timestamp(request.approval.at),
            })
          }}<br />{{
            t("审批意见：{p0}", {
              p0:
                request.approval.opinion ||
                (request.approval.outcome === "approved"
                  ? t("同意")
                  : t("未填写")),
            })
          }}
        </p>
        <details v-if="request.history?.length">
          <summary>
            {{ t("历史审批与撤回（{p0} 次）", { p0: request.history.length }) }}
          </summary>
          <p v-for="entry in request.history" :key="entry.withdrawal.at">
            {{
              t("{p0} 于 {p1} 通过：{p2}", {
                p0: entry.approval.approver,
                p1: timestamp(entry.approval.at),
                p2: entry.approval.opinion || t("同意"),
              })
            }}<br />{{
              t("{p0} 于 {p1} 撤回至待审批：{p2}", {
                p0: entry.withdrawal.actor,
                p1: timestamp(entry.withdrawal.at),
                p2: entry.withdrawal.reason || t("未填写原因"),
              })
            }}
          </p>
        </details>
        <p v-if="request.withdrawal">
          {{
            t("撤回人：{p0} · {p1}", {
              p0: request.withdrawal.actor,
              p1: timestamp(request.withdrawal.at),
            })
          }}<br />{{
            t("撤回原因：{p0}", {
              p0: request.withdrawal.reason || t("未填写"),
            })
          }}
        </p>
        <p>{{ fileStatuses[request.file_status] }}</p>
        <div v-if="request.attachments?.length">
          <h3>{{ t("申请附件") }}</h3>
          <p class="caption">
            {{ t("保留至 {p0}", { p0: request.attachments_retained_through }) }}
          </p>
          <ul>
            <li v-for="attachment in request.attachments" :key="attachment.id">
              <a
                class="attachment-link"
                :href="
                  apiUrl(`attachments/${encodeURIComponent(attachment.id)}`)
                "
                target="_blank"
                rel="noopener"
                >{{ attachment.name }}</a
              >
              · {{ Math.ceil(attachment.size / 1024) }} KB
            </li>
          </ul>
        </div>
        <p v-else-if="request.attachments_expired" class="caption">
          {{ t("已超过附件保留期限。") }}
        </p>
      </section>
      <section
        class="request-pdf"
        v-if="pendingReview || request.documents.length"
      >
        <div v-if="request.documents.length > 1" class="preview-tabs">
          <button
            v-for="doc in request.documents"
            :key="doc.id"
            :class="{ light: viewingDocument?.id !== doc.id }"
            :disabled="previewBusy"
            @click="viewDocument(doc)"
          >
            {{ t("查看 PDF {p0}", { p0: request.documents.indexOf(doc) + 1 }) }}
          </button>
        </div>
        <p v-if="pendingReview && !signatureVersion" class="caption">
          {{ t("请先保存个人签名，再预览和通过申请。驳回无需签名。") }}
        </p>
        <div v-if="previewBusy" role="status">
          <p v-if="!transfer">{{ t("正在准备请假条…") }}</p>
          <template v-else
            ><p>
              {{
                t("正在接收 PDF {p0}/{p1} · {p2} KB", {
                  p0: transfer.index,
                  p1: transfer.count,
                  p2: Math.ceil(transfer.loaded / 1024),
                })
              }}
            </p>
            <progress
              :aria-label="t('PDF 接收进度')"
              :value="transfer.total ? transfer.loaded : undefined"
              :max="transfer.total || 1"
          /></template>
        </div>
        <p v-if="previewError" role="alert" class="inline-error">
          {{ previewError }}
          <span v-if="pendingReview && preview">{{
            t("PDF 获取失败不影响审批，可核对左侧申请信息后签署。")
          }}</span>
        </p>
        <template v-if="previewUrls.length">
          <div v-if="previewUrls.length > 1" class="preview-tabs">
            <button
              v-for="(_, index) in previewUrls"
              :key="index"
              :class="{ light: selected !== index }"
              @click="choosePreview(index)"
            >
              {{
                t("请假条 {p0} {p1}", {
                  p0: index + 1,
                  p1: seen.has(index) ? "✓" : "",
                })
              }}
            </button>
          </div>
          <PdfPreview
            :url="previewUrls[selected]"
            :blob="previewBlobs[selected]"
            @loaded="rendered"
          />
          <SavePdf
            :resource="
              viewingDocument
                ? { kind: 'documents', id: viewingDocument.id }
                : { kind: 'previews', id: preview.id, position: selected }
            "
            :source-url="
              viewingDocument
                ? documentUrl(viewingDocument.id)
                : apiUrl(`previews/${preview.id}/${selected}`)
            "
            :blob="previewBlobs[selected]"
            :filename="
              viewingDocument?.name ||
              preview?.filenames?.[selected] ||
              t('请假条.pdf')
            "
          />
          <p v-if="preview?.watermark" class="caption">
            {{ t("签名水印：{p0}", { p0: preview.watermark }) }}
          </p>
        </template>
      </section>
    </div>
    <div class="dialog-footer">
      <template v-if="pendingReview">
        <label class="opinion-field"
          >{{ t("审批意见（驳回时必填）")
          }}<textarea
            v-model="opinion"
            maxlength="2000"
            rows="2"
            :disabled="busy"
            :aria-label="t('审批意见')"
          ></textarea>
        </label>
        <div class="approval-controls">
          <label class="radio"
            ><input
              v-model="confirmed"
              type="checkbox"
              :disabled="busy || !signatureVersion || !hasCurrentPreview"
            />{{ t("我已核对申请信息并确认使用当前签名签署") }}</label
          >
          <div class="actions">
            <button
              v-if="!hasCurrentPreview || previewError"
              class="light"
              :disabled="busy || previewBusy || !signatureVersion"
              @click="openPreview"
            >
              {{ preview ? t("更新审批预览") : t("加载审批预览") }}
            </button>
            <button v-if="canApprove" @click="approve">
              {{ t("确认通过并签署") }}
            </button>
            <span v-else class="caption" role="status">{{ approvalHint }}</span>
            <button
              class="danger"
              :disabled="busy || !opinion.trim()"
              @click="
                emit('decision', {
                  id: request.id,
                  outcome: 'rejected',
                  opinion: opinion.trim(),
                })
              "
            >
              {{ t("驳回申请") }}
            </button>
          </div>
        </div>
      </template>
      <div class="actions" v-else>
        <button
          v-if="
            request.status === 'approved' && request.file_status === 'failed'
          "
          :disabled="busy"
          @click="emit('retry', request.id)"
        >
          {{ t("重新生成文件") }}
        </button>
        <button
          v-if="canWithdraw"
          class="danger"
          :disabled="busy"
          @click="withdrawalDialog.showModal()"
        >
          {{ role === "student" ? t("撤回申请") : t("撤回") }}
        </button>
        <span
          v-if="!canWithdraw && request.file_status !== 'failed'"
          class="caption"
          >{{ t("当前申请只读") }}</span
        >
      </div>
    </div>
    <dialog
      ref="withdrawalDialog"
      class="preview-dialog feedback-dialog"
      aria-labelledby="withdraw-title"
    >
      <h2 id="withdraw-title">
        {{ role === "student" ? t("撤回申请") : t("撤回请假条") }}
      </h2>
      <p>
        {{
          role === "student"
            ? t("撤回后保留记录，不能继续审批。")
            : t(
                "撤回后回到待审批，可重新通过或驳回；保留历史审批记录，原 PDF 立即失效。",
              )
        }}
      </p>
      <label
        >{{ t("撤回原因（选填）")
        }}<textarea
          v-model="withdrawalReason"
          maxlength="2000"
          :disabled="busy"
        ></textarea>
      </label>
      <div class="actions">
        <button
          class="danger"
          :disabled="busy"
          @click="
            withdrawalDialog.close();
            emit('withdraw', {
              id: request.id,
              reason: withdrawalReason,
              approval_at: request.approval?.at,
            });
          "
        >
          {{ t("确认撤回") }}</button
        ><button class="light" @click="withdrawalDialog.close()">
          {{ t("取消") }}
        </button>
      </div>
    </dialog>
  </dialog>
</template>
