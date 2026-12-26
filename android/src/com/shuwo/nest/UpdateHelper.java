package com.shuwo.nest;

import android.app.Activity;
import android.app.DownloadManager;
import android.content.BroadcastReceiver;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.ParcelFileDescriptor;
import android.provider.Settings;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.FileInputStream;
import java.security.MessageDigest;

/**
 * Cloud-pushed APK: DownloadManager download, live progress for the WebView,
 * SHA-256 verification and one-shot launch of the system installer.
 *
 * State machine persisted in SharedPreferences:
 *   idle -> downloading -> verifying -> installing -> idle (after installer returns / app upgraded)
 *                         \-> failed
 * download_id is consumed before the installer is launched so returning from the
 * installer never re-launches it (the old v3.3.8 loop bug).
 */
public class UpdateHelper {
    private static final String PREFS = "nest_update_prefs";
    private static final String MIME = "application/vnd.android.package-archive";

    private static final String K_DOWNLOAD_ID = "download_id";
    private static final String K_TARGET_CODE = "target_version_code";
    private static final String K_VERSION_NAME = "version_name";
    private static final String K_SHA256 = "sha256";
    private static final String K_PHASE = "phase";
    private static final String K_ERROR = "error";
    private static final String K_PENDING_INSTALL = "pending_install_id";
    private static final String K_TOTAL = "total_bytes";
    private static final String K_INSTALL_LAUNCHED_AT = "install_launched_at";

    private static final String PHASE_DOWNLOADING = "downloading";
    private static final String PHASE_VERIFYING = "verifying";
    private static final String PHASE_INSTALLING = "installing";
    private static final String PHASE_FAILED = "failed";

    private final Activity activity;
    private final DownloadManager dm;
    private final SharedPreferences prefs;
    private final Object lock = new Object();
    private BroadcastReceiver receiver;
    private boolean verifyRunning;
    private volatile boolean resumed;

    public UpdateHelper(Activity activity) {
        this.activity = activity;
        this.dm = (DownloadManager) activity.getSystemService(Context.DOWNLOAD_SERVICE);
        this.prefs = activity.getSharedPreferences(PREFS, 0);
        registerReceiver();
    }

    private void registerReceiver() {
        if (dm == null) {
            return;
        }
        receiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                if (intent == null) {
                    return;
                }
                long downloadId = intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1L);
                if (downloadId <= 0) {
                    return;
                }
                synchronized (lock) {
                    if (prefs.getLong(K_DOWNLOAD_ID, -1L) != downloadId) {
                        return;
                    }
                    String phase = prefs.getString(K_PHASE, "");
                    if (!PHASE_DOWNLOADING.equals(phase) && !PHASE_VERIFYING.equals(phase)) {
                        return;
                    }
                }
                startVerify(downloadId);
            }
        };
        IntentFilter filter = new IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE);
        try {
            if (Build.VERSION.SDK_INT >= 33) {
                // DownloadManager 的完成广播由系统下载组件发出；Android 13+ 用 NOT_EXPORTED 会漏收，
                // 导致下载停在 100% 不进入校验/安装。广播里只取 downloadId，后续仍会查系统下载库并校验 SHA-256。
                activity.registerReceiver(receiver, filter, Context.RECEIVER_EXPORTED);
            } else {
                activity.registerReceiver(receiver, filter);
            }
        } catch (Exception ignored) {
            receiver = null;
        }
    }

    /** JS bridge: apkUrl, sha256, versionName, versionCode. Runs on the WebView bridge thread. */
    public void downloadAndInstall(final String apkUrl, final String sha256, final String versionName, final int versionCode) {
        activity.runOnUiThread(() -> beginDownload(apkUrl, sha256, versionName, versionCode));
    }

    private void beginDownload(String apkUrl, String sha256, String versionName, int versionCode) {
        if (apkUrl == null || !apkUrl.startsWith("http")) {
            toastOnUi("更新下载地址无效");
            return;
        }
        if (versionCode <= 0) {
            toastOnUi("更新版本信息无效");
            return;
        }
        if (currentVersionCode() >= versionCode) {
            synchronized (lock) {
                stopAndClearLocked();
            }
            toastOnUi("当前已经是最新版本");
            return;
        }
        if (dm == null) {
            try {
                activity.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(apkUrl)));
            } catch (Exception ignored) {
                toastOnUi("打不开下载链接");
            }
            return;
        }
        synchronized (lock) {
            stopAndClearLocked();
        }
        try {
            DownloadManager.Request request = new DownloadManager.Request(Uri.parse(apkUrl));
            String safeName = versionName == null ? "new" : versionName.replaceAll("[^0-9A-Za-z._-]", "_");
            request.setTitle(versionName == null || versionName.isEmpty()
                    ? "鼠窝 Nest 更新" : "鼠窝 Nest 更新 v" + versionName);
            request.setDescription("正在下载新版本…");
            request.setMimeType(MIME);
            request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            request.setAllowedOverMetered(true);
            request.setAllowedOverRoaming(true);
            request.setDestinationInExternalFilesDir(
                    activity, Environment.DIRECTORY_DOWNLOADS,
                    "nest-" + safeName + "-" + versionCode + ".apk");

            cleanupDownloadedApks();
            long id = dm.enqueue(request);
            synchronized (lock) {
                prefs.edit()
                        .putLong(K_DOWNLOAD_ID, id)
                        .putLong(K_TARGET_CODE, Math.max(0L, versionCode))
                        .putString(K_VERSION_NAME, versionName == null ? "" : versionName)
                        .putString(K_SHA256, sha256 == null ? "" : sha256.toLowerCase())
                        .putString(K_PHASE, PHASE_DOWNLOADING)
                        .remove(K_ERROR)
                        .remove(K_PENDING_INSTALL)
                        .remove(K_TOTAL)
                        .remove(K_INSTALL_LAUNCHED_AT)
                        .apply();
            }
            toastOnUi(versionName == null || versionName.isEmpty()
                    ? "已开始下载新版本" : "已开始下载 v" + versionName);
        } catch (Exception e) {
            toastOnUi("开始下载失败：" + e.getClass().getSimpleName());
        }
    }

    /** JS bridge: live download/verify/install state for the progress bar. */
    public String getDownloadStatus() {
        try {
            JSONObject o = new JSONObject();
            String phase;
            long downloadId;
            long targetCode;
            long pending;
            long totalStored;
            String versionName;
            String err;
            synchronized (lock) {
                phase = prefs.getString(K_PHASE, "");
                downloadId = prefs.getLong(K_DOWNLOAD_ID, -1L);
                targetCode = prefs.getLong(K_TARGET_CODE, 0L);
                pending = prefs.getLong(K_PENDING_INSTALL, -1L);
                totalStored = prefs.getLong(K_TOTAL, 0L);
                versionName = prefs.getString(K_VERSION_NAME, "");
                err = prefs.getString(K_ERROR, "");
            }
            if (phase == null || phase.isEmpty()) {
                o.put("hasState", false);
                o.put("phase", "idle");
                return o.toString();
            }
            o.put("hasState", true);
            o.put("versionName", versionName == null ? "" : versionName);
            o.put("versionCode", targetCode);
            o.put("downloadId", downloadId > 0 ? downloadId : 0L);
            String outPhase = phase;
            String outError = err == null ? "" : err;
            long downloaded = 0L;
            long total = totalStored;
            int status = 0;
            if (PHASE_DOWNLOADING.equals(phase) || PHASE_VERIFYING.equals(phase)) {
                DlInfo info = queryDownload(downloadId);
                if (info == null) {
                    outPhase = PHASE_FAILED;
                    outError = "下载任务已丢失，请重新下载";
                    status = DownloadManager.STATUS_FAILED;
                } else {
                    status = info.status;
                    downloaded = info.downloaded;
                    if (info.total > 0) {
                        total = info.total;
                    }
                    if (PHASE_VERIFYING.equals(phase)) {
                        if (total > 0) {
                            downloaded = total;
                        }
                    } else if (status == DownloadManager.STATUS_SUCCESSFUL) {
                        if (total <= 0) {
                            total = downloaded;
                        }
                        downloaded = total;
                    } else if (status == DownloadManager.STATUS_FAILED) {
                        outPhase = PHASE_FAILED;
                        outError = downloadErrorText(info.reason);
                    }
                }
            } else if (PHASE_INSTALLING.equals(phase)) {
                downloaded = total;
            }
            // 双保险：即使系统完成广播漏收，前端每 600ms 轮询进度时也会在这里接手校验并拉起安装器
            boolean needVerify = resumed
                    && (PHASE_DOWNLOADING.equals(phase) || PHASE_VERIFYING.equals(phase))
                    && status == DownloadManager.STATUS_SUCCESSFUL
                    && downloadId > 0;
            if (needVerify) {
                startVerify(downloadId);
                if (PHASE_DOWNLOADING.equals(outPhase)) {
                    outPhase = PHASE_VERIFYING;
                }
            }
            int pct = -1;
            if (PHASE_VERIFYING.equals(outPhase) || PHASE_INSTALLING.equals(outPhase)) {
                pct = 100;
            } else if (PHASE_FAILED.equals(outPhase)) {
                pct = 0;
            } else if (total > 0) {
                pct = (int) Math.max(0L, Math.min(100L, downloaded * 100L / total));
            }
            boolean pendingPermission = PHASE_INSTALLING.equals(phase)
                    && pending > 0
                    && !activity.getPackageManager().canRequestPackageInstalls();
            o.put("phase", outPhase);
            o.put("status", status);
            o.put("downloaded", Math.max(0L, downloaded));
            o.put("total", Math.max(0L, total));
            o.put("percent", pct);
            o.put("error", outError);
            o.put("pendingPermission", pendingPermission);
            return o.toString();
        } catch (Exception e) {
            return "{\"hasState\":false,\"phase\":\"idle\"}";
        }
    }

    /** JS bridge: installed package version, independent of the embedded web bundle. */
    public String getAppVersion() {
        try {
            PackageInfo pi = activity.getPackageManager().getPackageInfo(activity.getPackageName(), 0);
            long code = Build.VERSION.SDK_INT >= 28 ? pi.getLongVersionCode() : pi.versionCode;
            JSONObject o = new JSONObject();
            o.put("versionName", pi.versionName == null ? "" : pi.versionName);
            o.put("versionCode", code);
            return o.toString();
        } catch (Exception e) {
            return "{}";
        }
    }

    /** JS bridge: cancel an in-flight download or pending install. */
    public void cancelDownload() {
        boolean had = false;
        synchronized (lock) {
            String phase = prefs.getString(K_PHASE, "");
            if (PHASE_DOWNLOADING.equals(phase) || PHASE_VERIFYING.equals(phase)
                    || PHASE_INSTALLING.equals(phase) || PHASE_FAILED.equals(phase)) {
                had = true;
                stopAndClearLocked();
            }
        }
        if (had) {
            toastOnUi("已取消更新下载");
        }
    }

    /** JS bridge: dismiss a failed update notice. */
    public void dismissUpdate() {
        synchronized (lock) {
            if (!PHASE_INSTALLING.equals(prefs.getString(K_PHASE, ""))) {
                stopAndClearLocked();
            }
        }
    }

    /** JS bridge: reopen the "install unknown apps" settings page. */
    public void openInstallSettings() {
        activity.runOnUiThread(this::openInstallSettingsInternal);
    }

    private void openInstallSettingsInternal() {
        try {
            activity.startActivity(new Intent(
                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + activity.getPackageName())));
        } catch (Exception ignored) {
        }
    }

    private long currentVersionCode() {
        try {
            PackageInfo pi = activity.getPackageManager().getPackageInfo(activity.getPackageName(), 0);
            return Build.VERSION.SDK_INT >= 28 ? pi.getLongVersionCode() : pi.versionCode;
        } catch (Exception e) {
            return 0L;
        }
    }

    private void startVerify(final long downloadId) {
        synchronized (lock) {
            if (verifyRunning) {
                return;
            }
            if (prefs.getLong(K_DOWNLOAD_ID, -1L) != downloadId) {
                return;
            }
            String phase = prefs.getString(K_PHASE, "");
            if (!PHASE_DOWNLOADING.equals(phase) && !PHASE_VERIFYING.equals(phase)) {
                return;
            }
            if (!PHASE_VERIFYING.equals(phase)) {
                prefs.edit().putString(K_PHASE, PHASE_VERIFYING).apply();
            }
            verifyRunning = true;
        }
        new Thread(() -> verifyAndInstall(downloadId), "nest-update-verify").start();
    }

    private void verifyAndInstall(long downloadId) {
        boolean handedOff = false;
        try {
            long target;
            synchronized (lock) {
                if (prefs.getLong(K_DOWNLOAD_ID, -1L) != downloadId) {
                    return;
                }
                target = prefs.getLong(K_TARGET_CODE, 0L);
            }
            if (target <= 0L || (currentVersionCode() > 0 && currentVersionCode() >= target)) {
                synchronized (lock) {
                    stopAndClearLocked();
                }
                return;
            }
            DlInfo info = queryDownload(downloadId);
            if (info == null || info.status != DownloadManager.STATUS_SUCCESSFUL) {
                String msg = info != null && info.status == DownloadManager.STATUS_FAILED
                        ? downloadErrorText(info.reason) : "下载失败，请重新下载";
                synchronized (lock) {
                    failLocked(downloadId, msg, true);
                }
                return;
            }
            long total = info.total > 0 ? info.total : info.downloaded;
            synchronized (lock) {
                prefs.edit().putLong(K_TOTAL, Math.max(0L, total)).apply();
            }
            String expected;
            synchronized (lock) {
                expected = prefs.getString(K_SHA256, "");
            }
            if (expected != null && expected.length() == 64) {
                String actual = sha256OfDownloaded(downloadId);
                if (actual == null || !expected.equalsIgnoreCase(actual)) {
                    synchronized (lock) {
                        failLocked(downloadId, "安装包校验失败，请重新下载", true);
                    }
                    return;
                }
            }
            handedOff = true;
            activity.runOnUiThread(() -> {
                try {
                    finishInstall(downloadId);
                } finally {
                    synchronized (lock) {
                        verifyRunning = false;
                    }
                }
            });
        } catch (Exception e) {
            synchronized (lock) {
                failLocked(downloadId, "准备安装失败：" + e.getClass().getSimpleName(), false);
            }
        } finally {
            if (!handedOff) {
                synchronized (lock) {
                    verifyRunning = false;
                }
            }
        }
    }

    /** Runs on the UI thread. Leaves state at verifying if app is in background so onResume retries. */
    private void finishInstall(long downloadId) {
        synchronized (lock) {
            if (!resumed || activity.isFinishing() || activity.isDestroyed()) {
                return;
            }
            if (prefs.getLong(K_DOWNLOAD_ID, -1L) != downloadId) {
                return;
            }
            if (!PHASE_VERIFYING.equals(prefs.getString(K_PHASE, ""))) {
                return;
            }
            long target = prefs.getLong(K_TARGET_CODE, 0L);
            if (target > 0L && currentVersionCode() > 0 && currentVersionCode() >= target) {
                stopAndClearLocked();
                return;
            }
            if (!activity.getPackageManager().canRequestPackageInstalls()) {
                prefs.edit()
                        .putLong(K_PENDING_INSTALL, downloadId)
                        .putString(K_PHASE, PHASE_INSTALLING)
                        .apply();
                toastOnUi("请允许「安装未知应用」，开启后回来会自动继续安装");
                openInstallSettingsInternal();
                return;
            }
            if (!launchInstaller(downloadId)) {
                failLocked(downloadId, "无法拉起系统安装器，请重试", false);
            }
        }
    }

    /**
     * Launches the system installer once. Consumes download_id immediately so any later
     * onResume (cancel/return/upgrade) cannot trigger the installer again.
     */
    private boolean launchInstaller(long downloadId) {
        if (dm == null) {
            return false;
        }
        Uri uri = dm.getUriForDownloadedFile(downloadId);
        if (uri == null) {
            return false;
        }
        boolean launched = false;
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW);
            intent.setDataAndType(uri, MIME);
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            intent.setClipData(ClipData.newRawUri("apk", uri));
            activity.startActivity(intent);
            launched = true;
        } catch (Exception e) {
            try {
                Intent intent = new Intent(Intent.ACTION_INSTALL_PACKAGE);
                intent.setDataAndType(uri, MIME);
                intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                intent.setClipData(ClipData.newRawUri("apk", uri));
                intent.putExtra(Intent.EXTRA_NOT_UNKNOWN_SOURCE, true);
                activity.startActivity(intent);
                launched = true;
            } catch (Exception ignored) {
            }
        }
        if (!launched) {
            return false;
        }
        prefs.edit()
                .remove(K_DOWNLOAD_ID)
                .remove(K_PENDING_INSTALL)
                .putString(K_PHASE, PHASE_INSTALLING)
                .putLong(K_INSTALL_LAUNCHED_AT, System.currentTimeMillis())
                .remove(K_ERROR)
                .apply();
        return true;
    }

    public void onResume() {
        resumed = true;
        long verifyId = -1L;
        synchronized (lock) {
            String phase = prefs.getString(K_PHASE, "");
            long target = prefs.getLong(K_TARGET_CODE, 0L);
            long downloadId = prefs.getLong(K_DOWNLOAD_ID, -1L);
            long pending = prefs.getLong(K_PENDING_INSTALL, -1L);

            // Legacy prefs from v3.3.8 and older (no phase/target): drop them instead of re-installing.
            if (phase == null || phase.isEmpty()) {
                if (downloadId > 0 || pending > 0) {
                    stopAndClearLocked();
                }
                return;
            }
            if (target <= 0L) {
                stopAndClearLocked();
                return;
            }
            long current = currentVersionCode();
            // The new version is already installed (or newer): never prompt the old APK again.
            if (current > 0 && current >= target) {
                stopAndClearLocked();
                return;
            }
            if (PHASE_INSTALLING.equals(phase)) {
                if (pending > 0) {
                    if (activity.getPackageManager().canRequestPackageInstalls()) {
                        if (!launchInstaller(pending)) {
                            failLocked(pending, "无法拉起系统安装器，请重试", false);
                        }
                    }
                } else {
                    // Returned from the system installer (installed or cancelled): reset once.
                    clearUpdateKeysLocked();
                }
                return;
            }
            if (PHASE_FAILED.equals(phase)) {
                return;
            }
            if (PHASE_DOWNLOADING.equals(phase) || PHASE_VERIFYING.equals(phase)) {
                if (downloadId <= 0) {
                    clearUpdateKeysLocked();
                    return;
                }
                DlInfo info = queryDownload(downloadId);
                if (info == null) {
                    failLocked(downloadId, "下载任务已丢失，请重新下载", false);
                } else if (info.status == DownloadManager.STATUS_SUCCESSFUL) {
                    verifyId = downloadId;
                } else if (info.status == DownloadManager.STATUS_FAILED) {
                    failLocked(downloadId, downloadErrorText(info.reason), true);
                }
            }
        }
        if (verifyId > 0) {
            startVerify(verifyId);
        }
    }

    public void onPause() {
        resumed = false;
    }

    public void destroy() {
        resumed = false;
        if (receiver != null) {
            try {
                activity.unregisterReceiver(receiver);
            } catch (Exception ignored) {
            }
            receiver = null;
        }
    }

    private DlInfo queryDownload(long downloadId) {
        if (dm == null || downloadId <= 0) {
            return null;
        }
        Cursor cursor = null;
        try {
            cursor = dm.query(new DownloadManager.Query().setFilterById(downloadId));
            if (cursor == null || !cursor.moveToFirst()) {
                return null;
            }
            DlInfo info = new DlInfo();
            int si = cursor.getColumnIndex(DownloadManager.COLUMN_STATUS);
            info.status = si >= 0 ? cursor.getInt(si) : DownloadManager.STATUS_FAILED;
            int ri = cursor.getColumnIndex(DownloadManager.COLUMN_REASON);
            info.reason = ri >= 0 ? cursor.getInt(ri) : 0;
            int di = cursor.getColumnIndex(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR);
            info.downloaded = di >= 0 && !cursor.isNull(di) ? cursor.getLong(di) : 0L;
            int ti = cursor.getColumnIndex(DownloadManager.COLUMN_TOTAL_SIZE_BYTES);
            info.total = ti >= 0 && !cursor.isNull(ti) ? cursor.getLong(ti) : -1L;
            return info;
        } catch (Exception e) {
            return null;
        } finally {
            if (cursor != null) {
                try {
                    cursor.close();
                } catch (Exception ignored) {
                }
            }
        }
    }

    private int downloadStatus(long downloadId) {
        DlInfo info = queryDownload(downloadId);
        return info == null ? -1 : info.status;
    }

    private String sha256OfDownloaded(long downloadId) {
        try (ParcelFileDescriptor pfd = dm.openDownloadedFile(downloadId)) {
            if (pfd == null) {
                return null;
            }
            try (FileInputStream in = new FileInputStream(pfd.getFileDescriptor())) {
                MessageDigest digest = MessageDigest.getInstance("SHA-256");
                byte[] buffer = new byte[65536];
                int read;
                while ((read = in.read(buffer)) > 0) {
                    digest.update(buffer, 0, read);
                }
                StringBuilder hex = new StringBuilder();
                for (byte b : digest.digest()) {
                    hex.append(String.format("%02x", b & 255));
                }
                return hex.toString();
            }
        } catch (Exception ignored) {
            return null;
        }
    }

    private String downloadErrorText(int reason) {
        switch (reason) {
            case 1001:
                return "写入安装包失败";
            case 1002:
                return "下载地址返回异常";
            case 1004:
                return "网络中断，请重试";
            case 1005:
                return "下载跳转过多";
            case 1006:
                return "存储空间不足";
            case 1007:
                return "存储设备不可用";
            case 1008:
                return "下载无法继续";
            case 1009:
                return "文件已存在";
            case 1010:
                return "下载被系统阻止";
            default:
                return "下载失败（原因码 " + reason + "）";
        }
    }

    private void failLocked(long downloadId, String message, boolean removeDownload) {
        if (downloadId > 0) {
            long current = prefs.getLong(K_DOWNLOAD_ID, -1L);
            if (current != downloadId) {
                return;
            }
        }
        if (removeDownload && downloadId > 0 && dm != null) {
            try {
                dm.remove(downloadId);
            } catch (Exception ignored) {
            }
        }
        prefs.edit()
                .remove(K_DOWNLOAD_ID)
                .remove(K_PENDING_INSTALL)
                .putString(K_PHASE, PHASE_FAILED)
                .putString(K_ERROR, message == null ? "" : message)
                .apply();
        toastOnUi(message);
    }

    /** Removes stale nest-*.apk files so retries never hit ERROR_FILE_ALREADY_EXISTS. */
    private void cleanupDownloadedApks() {
        try {
            java.io.File dir = activity.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
            if (dir == null || !dir.isDirectory()) {
                return;
            }
            java.io.File[] files = dir.listFiles();
            if (files == null) {
                return;
            }
            for (java.io.File f : files) {
                String name = f.getName();
                if (name.startsWith("nest-") && name.endsWith(".apk")) {
                    // noinspection ResultOfMethodCallIgnored
                    f.delete();
                }
            }
        } catch (Exception ignored) {
        }
    }

    private void stopAndClearLocked() {
        long id = prefs.getLong(K_DOWNLOAD_ID, -1L);
        if (id > 0 && dm != null) {
            try {
                dm.remove(id);
            } catch (Exception ignored) {
            }
        }
        clearUpdateKeysLocked();
    }

    private void clearUpdateKeysLocked() {
        prefs.edit()
                .remove(K_DOWNLOAD_ID)
                .remove(K_TARGET_CODE)
                .remove(K_VERSION_NAME)
                .remove(K_SHA256)
                .remove(K_PHASE)
                .remove(K_ERROR)
                .remove(K_PENDING_INSTALL)
                .remove(K_TOTAL)
                .remove(K_INSTALL_LAUNCHED_AT)
                .apply();
    }

    private void toastOnUi(final String message) {
        if (message == null || message.isEmpty()) {
            return;
        }
        activity.runOnUiThread(() -> Toast.makeText(activity, message, Toast.LENGTH_SHORT).show());
    }

    private static final class DlInfo {
        int status;
        int reason;
        long downloaded;
        long total;
    }
}
