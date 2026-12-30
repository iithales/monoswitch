<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import Icon from './Icon.vue'
import CopyButton from './CopyButton.vue'
import { t, diagnostic } from './i18n'
import { isExtension } from './bridge'
import { platformTarget, selectInstaller, type Installer } from './installers'
import { createInstallerDownload } from './installer-download'

const props = defineProps<{
  upgrading: boolean
  refreshing: boolean
  connected: boolean
  hostError: string
}>()

const emit = defineEmits<{
  check: []
  back: []
  waiting: [boolean]
}>()

const installer = ref<Installer | null>(null)
const installerPlatform = ref('')
const installerError = ref('')
const installerDownload = shallowRef<ReturnType<
  typeof createInstallerDownload
> | null>(null)
const preparingInstaller = ref(isExtension)
const installerOpened = ref(false)
const installCommandCopied = ref(false)
const installCopyError = ref('')
const waitingForInstall = ref(false)
const installTimedOut = ref(false)
let disposed = false
let pollTimer: ReturnType<typeof setInterval> | undefined

const downloadState = computed(() =>
  installerDownload.value?.state.value ?? { phase: 'idle', id: null, error: '' },
)
const downloadReady = computed(() => downloadState.value.phase === 'ready')
const downloading = computed(() => downloadState.value.phase === 'downloading')
const linuxInstall = computed(
  () =>
    downloadReady.value &&
    installer.value?.os === 'linux' &&
    installer.value.file.endsWith('.run'),
)
const archiveInstaller = computed(
  () => installer.value?.file.endsWith('.zip') === true,
)
const installCommand = computed(
  () => installerDownload.value?.installCommand.value ?? '',
)
const setupTitle = computed(() => {
  if (linuxInstall.value) return '组件已下载，还需安装'
  if (installerOpened.value) return '安装完成后，自动连接'
  if (downloadReady.value)
    return archiveInstaller.value
      ? '解压后，打开安装器'
      : '组件已下载，继续安装'
  if (downloading.value) return '正在下载连接组件'
  return '连接你的显示器'
})

function setWaiting(value: boolean): void {
  waitingForInstall.value = value
  emit('waiting', value)
}

function stopPolling(): void {
  if (pollTimer) clearInterval(pollTimer)
  pollTimer = undefined
  setWaiting(false)
}

function checkInstallation(): void {
  stopPolling()
  installTimedOut.value = false
  if (props.upgrading) {
    emit('check')
    return
  }
  if (props.connected) return
  setWaiting(true)
  emit('check')
  const deadline = Date.now() + 600_000
  pollTimer = setInterval(() => {
    if (Date.now() > deadline || (props.connected && !props.upgrading)) {
      installTimedOut.value = !props.connected || props.upgrading
      stopPolling()
      return
    }
    emit('check')
  }, 3000)
}

function downloadInstaller(): void {
  void installerDownload.value?.download()
}

function openInstaller(): void {
  // Invoke immediately inside the click handler to retain Chrome's user gesture.
  const opened = installerDownload.value?.open()
  if (opened)
    void opened.then((success) => {
      if (success && !disposed) {
        installerOpened.value = true
        checkInstallation()
      }
    })
}

watch(
  () => downloadState.value.phase,
  (phase) => {
    installerOpened.value = false
    installCommandCopied.value = false
    installCopyError.value = ''
    installTimedOut.value = false
    if (phase === 'ready') checkInstallation()
    else stopPolling()
  },
)

async function prepareInstaller(): Promise<void> {
  if (!isExtension) return
  try {
    const platform = await chrome.runtime.getPlatformInfo()
    const target = platformTarget(platform)
    installerPlatform.value = target
      ? `${{ windows: 'Windows', macos: 'macOS', linux: 'Linux' }[target.os]} · ${target.arch === 'aarch64' ? 'ARM64' : 'x64'}`
      : `${platform.os} · ${platform.arch}`
    const response = await fetch(
      chrome.runtime.getURL('installers/catalog.json'),
    )
    if (response.ok) {
      const catalog: unknown = await response.json()
      if (disposed) return
      installer.value = selectInstaller(
        catalog,
        platform,
        chrome.runtime.id,
        chrome.runtime.getManifest().version,
      )
      if (installer.value) {
        installerDownload.value = createInstallerDownload(installer.value)
        await installerDownload.value.restore()
      }
    }
  } catch {
    installer.value = null
    installerError.value =
      '无法准备安装器，请在 chrome://extensions 重新加载 MonoSwitch 后重试。'
  } finally {
    preparingInstaller.value = false
  }
}

onMounted(() => {
  void prepareInstaller()
  if (props.upgrading) emit('check')
})

onUnmounted(() => {
  disposed = true
  if (pollTimer) clearInterval(pollTimer)
  pollTimer = undefined
  installerDownload.value?.dispose()
})
</script>

<template>
  <section class="setup-card">
    <div class="setup-content">
      <span v-if="installerPlatform" class="installer-platform">{{ installerPlatform }}</span>
      <p class="section-kicker">{{ t(upgrading ? "更新或重新安装组件" : "首次设置 · 仅需一次") }}</p>
      <h2>{{ t(setupTitle) }}</h2>
      <p v-if="upgrading">{{ t("运行安装器即可更新，无需删除旧组件。完成后返回，原有配置会保留。") }}</p>
      <p v-if="linuxInstall && installCommand">{{ t("已下载 Install MonoSwitch.run。在文件属性中允许执行后双击，或复制下方命令运行；成功后安装器自动删除。") }}</p>
      <p v-else-if="linuxInstall">{{ t("在文件夹中找到安装器，在文件属性中允许执行，再双击运行。") }}</p>
      <p v-else-if="installerOpened && archiveInstaller">{{ t("解压后双击 Install MonoSwitch，按提示授权。成功后安装器会自动删除。") }}</p>
      <p v-else-if="installerOpened">{{ t("在系统窗口中完成安装，回到这里即可。") }}</p>
      <p v-else-if="downloadReady && archiveInstaller">{{ t("解压后双击 Install MonoSwitch，按提示授权。完成后自动连接并删除安装器。") }}</p>
      <p v-else-if="downloadReady">{{ t("点击下方按钮，按系统提示完成安装。") }}</p>
      <p v-else-if="downloading">{{ t("请稍候，下载完成后会显示安装步骤。") }}</p>
      <p v-else>{{ t("安装一个轻量连接组件，之后都在扩展中切换。") }}</p>
      <div v-if="downloadState.error" class="message danger install-error" role="alert">
        <Icon name="info" :size="17" /><span>{{ t(downloadState.error) }}</span>
      </div>
      <div v-if="linuxInstall && installCommand" class="install-command">
        <span>{{ t("仅首次安装需要 · 按需确认系统授权") }}</span>
        <code tabindex="0" :aria-label='t("Linux 安装命令")'>{{ installCommand }}</code>
      </div>
      <p v-if="installCopyError" class="message danger" role="alert">{{ t(installCopyError) }}</p>
      <CopyButton v-if="linuxInstall && installCommand" :text="installCommand" label="复制安装命令"
        @start="installCopyError = ''; installCommandCopied = false"
        @copied="installCommandCopied = true; checkInstallation()"
        @error="installCopyError = '复制失败，请选中上方命令手动复制。'" />
      <button v-else-if="linuxInstall" class="primary-button" @click="installerDownload?.show()">{{ t("在文件夹中显示") }}<Icon name="external" :size="17" />
      </button>
      <button v-else-if="installer && downloadReady" class="primary-button" @click="openInstaller">
        {{ t(installerOpened ? '再次打开' : archiveInstaller ? '解压安装包' : '打开安装器') }}
        <Icon name="external" :size="17" />
      </button>
      <button v-else-if="installer" class="primary-button" :disabled="downloading || preparingInstaller" @click="downloadInstaller">
        <Icon v-if="downloading" name="refresh" :size="17" class="spinning" />
        {{ t(downloading ? '正在下载…' : ['interrupted', 'missing'].includes(downloadState.phase) ? '重新下载' : '下载组件') }}
        <Icon v-if="!downloading" name="arrow" :size="17" />
      </button>
      <p v-else-if="preparingInstaller" class="installer-unavailable" role="status">{{ t("正在准备安装包…") }}</p>
      <p
        v-else-if="!installer"
        class="installer-unavailable"
      >
        {{
          t(installerError || (isExtension
            ? '此扩展包尚未包含当前系统的安装器，请使用对应系统的完整发布包。'
            : '请先在 Chrome 中加载 MonoSwitch 扩展。'))
        }}
      </p>
      <div class="install-actions">
        <button v-if="installer && downloadReady" class="text-button" @click="installerDownload?.download(true)">{{ t("重新下载") }}</button>
        <button v-if="upgrading" class="text-button" @click="stopPolling(); emit('back')">{{ t("返回") }}</button>
        <button v-if="downloadReady && (!linuxInstall || installCommand)" class="text-button" @click="installerDownload?.show()">{{ t("在文件夹中显示") }}</button>
        <button class="text-button" :disabled="refreshing" @click="checkInstallation">
          {{ t(refreshing ? '检测中…' : downloadState.phase === 'idle' ? '已安装，重新检测' : '重新检测') }}
        </button>
      </div>
      <p v-if="installCommandCopied" class="install-copy-status" role="status">{{ t("已复制，请在终端粘贴并回车。复制命令不会自动安装。") }}</p>
      <p v-if="installTimedOut" class="installer-unavailable" role="status">{{ t("尚未检测到组件，完成安装后可点击“重新检测”。") }}</p>
      <p v-else-if="waitingForInstall && downloadReady" class="install-waiting" role="status">
        <span class="waiting-dot"></span>{{ t("正在等待组件连接，无需反复刷新") }}</p>
      <details v-if="linuxInstall" class="diagnostics install-help">
        <summary>{{ t("通过文件管理器安装") }}</summary>
        <p>{{ t("点击“在文件夹中显示”，在文件属性的权限页勾选“允许执行”，再双击安装器。若仍无法启动，请使用上方终端命令。") }}</p>
      </details>
      <details v-if="hostError" class="diagnostics"><summary>{{ t('连接详情') }}</summary><p>{{ diagnostic(hostError) }}</p></details>
    </div>
  </section>
</template>
