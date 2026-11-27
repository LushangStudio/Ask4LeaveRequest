<script setup>
import { t, locale } from "./i18n.js";

import { computed, onMounted, onUnmounted, reactive, ref } from "vue";
import { api, apiUrl } from "./api.js";
import LeaveForm from "./components/LeaveForm.vue";
import RequestList from "./components/RequestList.vue";
import SignatureEditor from "./components/SignatureEditor.vue";
import AccountMenu from "./components/AccountMenu.vue";
import FeedbackDialog from "./components/FeedbackDialog.vue";

const user = ref(null);
const viewRole = ref("student");
const identity = ref("student-a");
const records = ref([]);
const message = ref("");
const formMessage = ref("");
const busy = ref(false);
const formVersion = ref(0);
const studentTab = ref("apply");
const identities = ref([]);
const signatureVersion = ref(null);
const filterDraft = reactive({ query: "", starts: "", ends: "" });
const reviewFilters = ref({ ...filterDraft });
const reviewPage = ref({ page: 1, pages: 1, total: 0 });
const filterError = computed(() =>
  filterDraft.starts &&
  filterDraft.ends &&
  filterDraft.starts > filterDraft.ends
    ? t("开始日期不能晚于结束日期")
    : "",
);
function applyReviewFilters() {
  if (
    viewRole.value !== "counselor" ||
    !user.value ||
    filterError.value ||
    busy.value
  )
    return;
  reviewFilters.value = { ...filterDraft, query: filterDraft.query.trim() };
  reviewPage.value = { page: 1, pages: 1, total: 0 };
  run(loadRecords);
}
function clearReviewFilterDraft() {
  Object.assign(filterDraft, { query: "", starts: "", ends: "" });
}
function resetReviewFilters() {
  clearReviewFilterDraft();
  reviewFilters.value = { ...filterDraft };
  reviewPage.value = { page: 1, pages: 1, total: 0 };
}
function changeReviewPage(page) {
  if (busy.value) return;
  reviewPage.value.page = page;
  run(loadRecords);
}
function changeView() {
  resetReviewFilters();
  run(loadRecords);
}
function batchApprove({ ids, opinion }) {
  return run(async () => {
    const result = await api("requests/batch-approve", {
      ids,
      opinion,
      signature_version: signatureVersion.value,
    });
    await loadRecords();
    message.value = t("已通过 {p0} 份申请。", { p0: result.approved });
  });
}
function batchExport(ids) {
  return run(async () => {
    const zip = await api("requests/batch-export", { ids });
    if (!(zip instanceof Blob))
      throw new Error(t("未收到 PDF 压缩包，请刷新后重试"));
    const url = URL.createObjectURL(zip);
    const link = document.createElement("a");
    link.href = url;
    link.download = t("请假条.zip");
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  });
}
function batchRecords(ids) {
  return run(async () => {
    const file = await api("requests/batch-records", { ids, locale });
    const url = URL.createObjectURL(file);
    const link = document.createElement("a");
    link.href = url;
    link.download = t("请假记录表.csv");
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  });
}
const runtime = ref({
  mode: "test",
  demo_login: false,
  uis_login: false,
  app_list_url: "/",
});
const loginHint = computed(() =>
  runtime.value.demo_login
    ? t("请选择演示身份开始体验。")
    : runtime.value.uis_login
      ? t("请使用复旦UIS登录。")
      : t("请通过运维提供的测试登录链接进入。"),
);
const profile = computed(() =>
  user.value
    ? [
        user.value.name,
        ...["college", "major", "grade", "class_name", "student_number"].map(
          (key) => user.value.profile[key],
        ),
      ]
        .filter(Boolean)
        .join(" · ")
    : "",
);

async function loadRecords() {
  try {
    const currentUser = await api("me");
    const roles = currentUser.roles || [currentUser.role];
    if (!roles.includes(viewRole.value)) viewRole.value = roles[0] || "";
    let rows = [];
    if (viewRole.value === "counselor") {
      const result = await api("requests/review-list", {
        page: reviewPage.value.page,
        query: reviewFilters.value.query,
        starts: reviewFilters.value.starts || null,
        ends: reviewFilters.value.ends || null,
      });
      rows = result.records;
      reviewPage.value = {
        page: result.page,
        pages: result.pages,
        total: result.total,
      };
    } else if (viewRole.value === "student")
      rows = await api("requests?view=student");
    user.value = currentUser;
    identity.value = currentUser.id;
    records.value = rows;
  } catch (error) {
    // Never retain another identity's records after the session changes or expires.
    user.value = null;
    records.value = [];
    signatureVersion.value = null;
    throw error;
  }
}
async function run(
  action,
  { messageTarget = message, silentUnauthorized = false } = {},
) {
  if (busy.value) return;
  busy.value = true;
  messageTarget.value = "";
  try {
    await action();
  } catch (error) {
    if (!(silentUnauthorized && error.status === 401))
      messageTarget.value =
        error.status === 401 ? loginHint.value : error.message;
  } finally {
    busy.value = false;
  }
}
function login() {
  return run(async () => {
    await api("demo/login", { person_id: identity.value });
    resetReviewFilters();
    user.value = null;
    records.value = [];
    signatureVersion.value = null;
    formMessage.value = "";
    formVersion.value++;
    studentTab.value = "apply";
    await loadRecords();
  });
}
function submit(payload) {
  return run(
    async () => {
      await api("requests", payload);
      formVersion.value++;
      await loadRecords();
      studentTab.value = "records";
      message.value = t("申请已提交，等待辅导员审批。");
    },
    { messageTarget: formMessage },
  );
}
function decide({ id, outcome, opinion, preview_id }) {
  return run(async () => {
    await api(`requests/${id}/decision`, { outcome, opinion, preview_id });
    await loadRecords();
    message.value = t("审批结果已保存");
  });
}
function retry(id) {
  return run(async () => {
    await api(`requests/${id}/retry`, {});
    await loadRecords();
  });
}
function withdraw({ id, reason, approval_at }) {
  return run(async () => {
    await api(`requests/${id}/withdraw`, {
      reason,
      role: viewRole.value,
      approval_at,
    });
    await loadRecords();
    message.value =
      viewRole.value === "counselor"
        ? t("已退回待审批，原 PDF 失效，历史记录保留。")
        : t("已撤回，历史记录保留。");
  });
}
function logout() {
  return run(async () => {
    await api("logout", {});
    resetReviewFilters();
    user.value = null;
    records.value = [];
    signatureVersion.value = null;
    formMessage.value = "";
    message.value = loginHint.value;
  });
}
let pollTimer;
onUnmounted(() => {
  clearInterval(pollTimer);
});
onMounted(async () => {
  pollTimer = setInterval(() => {
    if (
      document.visibilityState === "visible" &&
      user.value &&
      !busy.value &&
      records.value.some((row) => row.file_status === "generating")
    ) {
      run(loadRecords);
    }
  }, 3000);
  try {
    runtime.value = await api("runtime");
    if (runtime.value.demo_login) {
      identities.value = await api("demo/identities");
      if (identities.value.length) identity.value = identities.value[0].id;
    }
  } catch (error) {
    message.value = error.message;
  }
  await run(loadRecords, { silentUnauthorized: true });
});
</script>

<template>
  <header class="app-header">
    <div class="header-inner">
      <div class="brand">
        <div class="brand-icon">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            aria-hidden="true"
          >
            <path
              d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"
            />
            <path d="M14 2v6h6M8 13h8M8 17h5" />
          </svg>
        </div>
        <div>
          <p>STUDENT AFFAIRS DESK</p>
          <h1>{{ t("电子请假工作台") }}</h1>
        </div>
      </div>
      <div class="header-actions">
        <a
          v-if="user?.is_admin"
          class="button outline"
          href="class-management/"
          >{{ t("班级管理") }}</a
        >
        <a class="button outline" :href="runtime.app_list_url">{{
          t("← 返回应用列表")
        }}</a>
        <label v-if="user?.roles?.length > 1" class="role-switch"
          >{{ t("当前视角")
          }}<select v-model="viewRole" :disabled="busy" @change="changeView">
            <option value="student">{{ t("学生") }}</option>
            <option value="counselor">{{ t("辅导员") }}</option>
          </select>
        </label>
        <AccountMenu v-if="user" :user="user" :busy="busy" @logout="logout" />
        <a
          v-else-if="runtime.uis_login"
          class="button"
          :href="apiUrl('auth/login')"
          >{{ t("使用复旦UIS登录") }}</a
        >
        <span v-else class="tag">{{
          runtime.demo_login ? t("本地演示") : t("测试联调")
        }}</span>
      </div>
    </div>
  </header>
  <main>
    <section class="hero">
      <div>
        <small>{{
          viewRole === "counselor" ? "APPROVAL WORKSPACE" : "LEAVE REQUEST"
        }}</small>
        <h2>
          {{ viewRole === "counselor" ? t("审批与签署") : t("申请与进度") }}
        </h2>
        <p>{{ t("课程、活动与其他事项统一申请，审批后生成签名文书。") }}</p>
      </div>
      <div v-if="runtime.demo_login" class="identity">
        <label for="identity">{{ t("当前演示身份") }}</label>
        <select id="identity" v-model="identity" :disabled="busy">
          <option
            v-for="person in identities"
            :key="person.id"
            :value="person.id"
          >
            {{ person.name }} ·
            {{
              person.role === "both"
                ? t("学生兼辅导员")
                : person.role === "student"
                  ? t("学生")
                  : t("辅导员")
            }}
          </option>
        </select>
        <button id="login" :disabled="busy" @click="login">
          {{ t("切换身份") }}
        </button>
      </div>
      <div v-else-if="user" class="workspace-summary">
        <strong>{{ records.length }}</strong
        ><span>{{
          viewRole === "counselor" ? t("份班级申请") : t("份我的申请")
        }}</span>
      </div>
    </section>
    <div
      v-if="runtime.mode !== 'production' || user?.auth_provider === 'test'"
      class="notice"
    >
      {{
        t("{p0}仅使用虚构数据，生成文件不是正式请假凭证。", {
          p0:
            user?.auth_provider === "test" || runtime.mode === "test"
              ? t("测试联调环境")
              : t("演示环境"),
        })
      }}
    </div>
    <FeedbackDialog :message="message" @close="message = ''" />
    <SignatureEditor
      v-if="user && viewRole === 'counselor'"
      :key="user.id"
      @saved="signatureVersion = $event.version"
    />
    <nav
      v-if="user && viewRole === 'student'"
      class="student-tabs"
      role="tablist"
      :aria-label="t('学生工作台')"
    >
      <button
        id="apply-tab"
        role="tab"
        :aria-selected="studentTab === 'apply'"
        aria-controls="apply-panel"
        :tabindex="studentTab === 'apply' ? 0 : -1"
        @keydown.right.prevent="
          studentTab = 'records';
          $event.currentTarget.nextElementSibling.focus();
        "
        @click="studentTab = 'apply'"
      >
        {{ t("新建请假申请") }}
      </button>
      <button
        id="records-tab"
        role="tab"
        :aria-selected="studentTab === 'records'"
        aria-controls="records-panel"
        :tabindex="studentTab === 'records' ? 0 : -1"
        @keydown.left.prevent="
          studentTab = 'apply';
          $event.currentTarget.previousElementSibling.focus();
        "
        @click="studentTab = 'records'"
      >
        {{ t("我的申请（{p0}）", { p0: records.length }) }}
      </button>
    </nav>
    <div class="workspace single-column" :aria-busy="busy">
      <div
        v-if="user && viewRole === 'student'"
        v-show="studentTab === 'apply'"
        id="apply-panel"
        role="tabpanel"
        aria-labelledby="apply-tab"
      >
        <LeaveForm
          v-if="user && viewRole === 'student'"
          :key="`${user.id}-${formVersion}`"
          :profile="profile"
          :busy="busy"
          :message="formMessage"
          :max-end-date="runtime.max_end_date"
          @submit="submit"
          @message="formMessage = $event"
        />
      </div>
      <section
        v-show="!user || viewRole !== 'student' || studentTab === 'records'"
        id="records-panel"
        :role="user && viewRole === 'student' ? 'tabpanel' : undefined"
        :aria-labelledby="viewRole === 'student' ? 'records-tab' : 'list-title'"
        class="panel"
      >
        <div class="section-title">
          <h2 id="list-title">
            {{ viewRole === "counselor" ? t("我负责的申请") : t("我的申请") }}
          </h2>
          <button
            id="refresh"
            class="light"
            :disabled="busy"
            @click="run(loadRecords)"
          >
            {{ t("刷新") }}
          </button>
        </div>
        <form
          v-if="user && viewRole === 'counselor'"
          class="review-filters"
          @submit.prevent
        >
          <label class="review-search"
            >{{ t("搜索申请")
            }}<input
              v-model="filterDraft.query"
              type="search"
              maxlength="100"
              :placeholder="t('姓名、事项或请假原因')"
              :disabled="busy"
          /></label>
          <label
            >{{ t("请假开始日期")
            }}<input v-model="filterDraft.starts" type="date" :disabled="busy"
          /></label>
          <label
            >{{ t("请假结束日期")
            }}<input v-model="filterDraft.ends" type="date" :disabled="busy"
          /></label>
          <div class="actions">
            <button
              type="button"
              :disabled="busy || !!filterError"
              @click="applyReviewFilters"
            >
              {{ t("搜索") }}
            </button>
            <button
              type="button"
              class="light"
              :disabled="busy"
              @click="clearReviewFilterDraft"
            >
              {{ t("清空条件") }}
            </button>
          </div>
          <p v-if="filterError" class="inline-error" role="alert">
            {{ filterError }}
          </p>
        </form>
        <div id="records" class="records">
          <div v-if="!user" class="empty">
            <p>{{ loginHint }}</p>
            <a
              v-if="runtime.uis_login"
              class="button"
              :href="apiUrl('auth/login')"
              >{{ t("使用复旦UIS登录") }}</a
            >
          </div>
          <div
            v-else-if="!records.length && viewRole !== 'counselor'"
            class="empty"
          >
            {{ t("暂时没有申请") }}<br /><small>{{
              t("提交后可在这里查看处理进度")
            }}</small>
          </div>
          <RequestList
            v-else
            :key="`${user.id}-${viewRole}`"
            :records="records"
            :role="viewRole"
            :busy="busy"
            :signature-version="signatureVersion"
            :review-page="viewRole === 'counselor' ? reviewPage : null"
            :review-filters="reviewFilters"
            @page="changeReviewPage"
            @batch-approve="batchApprove"
            @batch-export="batchExport"
            @batch-records="batchRecords"
            @decision="decide"
            @retry="retry"
            @withdraw="withdraw"
          />
        </div>
      </section>
    </div>
  </main>
  <footer>{{ t("路上工作室 · Lushang Studio") }}</footer>
</template>
