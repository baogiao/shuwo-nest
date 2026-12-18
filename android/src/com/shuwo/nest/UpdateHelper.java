package com.shuwo.nest;

import android.app.Activity;
import android.app.DownloadManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.ParcelFileDescriptor;
import android.widget.Toast;

import java.io.FileInputStream;
import java.security.MessageDigest;

/** Handles cloud-pushed APK downloads, SHA-256 verification and the system installer. */
public class UpdateHelper {
    private static final String PREFS = "nest_update_prefs";
    private static final String MIME = "application/vnd.android.package-archive";
    private final Activity activity;
    private final DownloadManager dm;
    private final SharedPreferences prefs;
    private BroadcastReceiver receiver;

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
                final long downloadId = intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1L);
                long expected = prefs.getLong("download_id", -1L);
                if (downloadId <= 0 || downloadId != expected) {
                    return;
                }
                new Thread(() -> verifyAndInstall(downloadId)).start();
            }
        };
        IntentFilter filter = new IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE);
        try {
            if (Build.VERSION.SDK_INT >= 33) {
                activity.registerReceiver(receiver, filter, Context.RECEIVER_NOT_EXPORTED);
            } else {
                activity.registerReceiver(receiver, filter);
            }
        } catch (Exception ignored) {
            receiver = null;
        }
    }

    // JS 桥约定参数顺序：apkUrl, sha256, versionName, versionCode
    public void downloadAndInstall(String apkUrl, String sha256, String versionName, int versionCode) {
        activity.runOnUiThread(() -> beginDownload(apkUrl, sha256, versionName, versionCode));
    }

    private void beginDownload(String apkUrl, String sha256, String versionName, int versionCode) {
        if (apkUrl == null || !apkUrl.startsWith("http")) {
            toastOnUi("更新下载地址无效");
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
        if (!activity.getPackageManager().canRequestPackageInstalls()) {
            try {
                activity.startActivity(new Intent(
                        android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + activity.getPackageName())));
                toastOnUi("请先允许「安装未知应用」，下载完成后会自动提示安装");
            } catch (Exception ignored) {
            }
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

            long id = dm.enqueue(request);
            prefs.edit()
                    .putLong("download_id", id)
                    .putString("sha256", sha256 == null ? "" : sha256.toLowerCase())
                    .putString("version_name", versionName == null ? "" : versionName)
                    .apply();
            toastOnUi(versionName == null || versionName.isEmpty()
                    ? "已开始下载新版本" : "已开始下载 v" + versionName);
        } catch (Exception e) {
            toastOnUi("开始下载失败：" + e.getClass().getSimpleName());
        }
    }

    private int downloadStatus(long downloadId) {
        try (Cursor cursor = dm.query(new DownloadManager.Query().setFilterById(downloadId))) {
            if (cursor == null || !cursor.moveToFirst()) {
                return -1;
            }
            int index = cursor.getColumnIndex(DownloadManager.COLUMN_STATUS);
            return index < 0 ? -1 : cursor.getInt(index);
        } catch (Exception ignored) {
            return -1;
        }
    }

    private void verifyAndInstall(long downloadId) {
        try {
            if (downloadStatus(downloadId) != DownloadManager.STATUS_SUCCESSFUL) {
                prefs.edit().remove("download_id").apply();
                toastOnUi("下载失败，稍后再试一次");
                return;
            }
            String expected = prefs.getString("sha256", "");
            if (expected != null && expected.length() == 64) {
                String actual = sha256OfDownloaded(downloadId);
                if (actual == null || !expected.equalsIgnoreCase(actual)) {
                    prefs.edit().remove("download_id").apply();
                    toastOnUi("安装包校验失败，已取消安装");
                    return;
                }
            }
            installDownloaded(downloadId);
        } catch (Exception e) {
            toastOnUi("准备安装失败：" + e.getClass().getSimpleName());
        }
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

    private void installDownloaded(long downloadId) {
        activity.runOnUiThread(() -> {
            if (activity.getPackageManager().canRequestPackageInstalls()) {
                if (launchInstaller(downloadId)) {
                    prefs.edit().remove("pending_install_id").apply();
                } else {
                    toastOnUi("无法拉起系统安装器");
                }
                return;
            }
            prefs.edit().putLong("pending_install_id", downloadId).apply();
            toastOnUi("请允许「安装未知应用」，回到鼠窝后会自动弹出安装");
            try {
                activity.startActivity(new Intent(
                        android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + activity.getPackageName())));
            } catch (Exception ignored) {
            }
        });
    }

    private boolean launchInstaller(long downloadId) {
        try {
            Uri uri = dm.getUriForDownloadedFile(downloadId);
            if (uri == null) {
                return false;
            }
            Intent intent = new Intent(Intent.ACTION_VIEW);
            intent.setDataAndType(uri, MIME);
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            activity.startActivity(intent);
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    public void onResume() {
        long pending = prefs.getLong("pending_install_id", -1L);
        if (pending > 0) {
            if (activity.getPackageManager().canRequestPackageInstalls()) {
                prefs.edit().remove("pending_install_id").apply();
                if (!launchInstaller(pending)) {
                    toastOnUi("无法拉起系统安装器");
                }
            }
            return;
        }
        long downloadId = prefs.getLong("download_id", -1L);
        if (downloadId <= 0 || dm == null) {
            return;
        }
        new Thread(() -> {
            if (downloadStatus(downloadId) == DownloadManager.STATUS_SUCCESSFUL) {
                verifyAndInstall(downloadId);
            }
        }).start();
    }

    public void destroy() {
        if (receiver != null) {
            try {
                activity.unregisterReceiver(receiver);
            } catch (Exception ignored) {
            }
            receiver = null;
        }
    }

    private void toast(String message) {
        Toast.makeText(activity, message, Toast.LENGTH_SHORT).show();
    }

    private void toastOnUi(String message) {
        activity.runOnUiThread(() -> toast(message));
    }
}