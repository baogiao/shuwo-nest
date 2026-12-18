package com.shuwo.nest;

import android.content.Context;
import android.os.Process;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.RandomAccessFile;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/** Boots the embedded Node.js server and manages its local files. */
final class NestCore {
    static final String BASE = "http://127.0.0.1:38678/";
    static final int PORT = 38678;
    private static final Object LOCK = new Object();
    private static java.lang.Process nodeProcess;

    private NestCore() {
    }

    static void ensureServer(Context context) throws IOException {
        synchronized (LOCK) {
            prepareFiles(context);
            if (portOpen()) {
                return;
            }
            killStaleServer(context);
            startNodeServer(context);
        }
    }

    static void stopNode() {
        synchronized (LOCK) {
            try {
                java.lang.Process process = nodeProcess;
                if (process != null && process.isAlive()) {
                    process.destroy();
                }
            } catch (Exception ignored) {
            }
            nodeProcess = null;
        }
    }

    private static void prepareFiles(Context context) throws IOException {
        File filesDir = context.getFilesDir();
        File appDir = new File(filesDir, "app");
        File marker = new File(appDir, ".bundle-version");
        if (!marker.exists() || !BuildInfo.BUNDLE_STAMP.equals(readSmallFile(marker))) {
            deleteRecursive(appDir);
            if (!appDir.mkdirs() && !appDir.isDirectory()) {
                throw new IOException("建不了 app 目录");
            }
            try (InputStream in = context.getAssets().open("nest-app.zip");
                 ZipInputStream zip = new ZipInputStream(in)) {
                byte[] buffer = new byte[16384];
                ZipEntry entry;
                while ((entry = zip.getNextEntry()) != null) {
                    String name = entry.getName();
                    if (name == null || name.isEmpty() || name.startsWith("/") || name.contains("..")) {
                        zip.closeEntry();
                        continue;
                    }
                    File out = new File(appDir, name);
                    if (entry.isDirectory()) {
                        out.mkdirs();
                    } else {
                        File parent = out.getParentFile();
                        if (parent != null) {
                            parent.mkdirs();
                        }
                        try (FileOutputStream fos = new FileOutputStream(out)) {
                            int read;
                            while ((read = zip.read(buffer)) > 0) {
                                fos.write(buffer, 0, read);
                            }
                        }
                    }
                    zip.closeEntry();
                }
            }
            writeSmallFile(marker, BuildInfo.BUNDLE_STAMP);
        }

        File caFile = new File(filesDir, "cacert.pem");
        try (InputStream in = context.getAssets().open("cacert.pem");
             FileOutputStream out = new FileOutputStream(caFile)) {
            byte[] buffer = new byte[8192];
            int read;
            while ((read = in.read(buffer)) > 0) {
                out.write(buffer, 0, read);
            }
        }
        new File(filesDir, "tmp").mkdirs();
        new File(filesDir, "data").mkdirs();
    }

    private static void killStaleServer(Context context) {
        File pidFile = new File(context.getFilesDir(), "server.pid");
        if (!pidFile.exists()) {
            return;
        }
        try {
            int pid = Integer.parseInt(readSmallFile(pidFile).trim());
            if (pid > 0 && pid != android.os.Process.myPid()) {
                try {
                    new ProcessBuilder("/system/bin/kill", "-9", String.valueOf(pid))
                            .redirectErrorStream(true)
                            .start()
                            .waitFor();
                } catch (Exception ignored) {
                }
                android.os.Process.sendSignal(pid, 9);
            }
        } catch (Exception ignored) {
        }
        pidFile.delete();
        try {
            Thread.sleep(300L);
        } catch (InterruptedException ignored) {
        }
    }

    private static void startNodeServer(Context context) throws IOException {
        File filesDir = context.getFilesDir();
        File appDir = new File(filesDir, "app");
        String nativeDir = context.getApplicationInfo().nativeLibraryDir;
        File nodeBin = new File(nativeDir, "libnode.so");
        if (!nodeBin.exists()) {
            throw new IOException("少了 libnode.so（" + nativeDir + "）");
        }
        try {
            nodeBin.setExecutable(true);
        } catch (Exception ignored) {
        }

        File logFile = new File(filesDir, "server.log");
        ProcessBuilder pb = new ProcessBuilder(
                nodeBin.getAbsolutePath(),
                new File(appDir, "server/index.js").getAbsolutePath());
        pb.directory(appDir);
        pb.redirectErrorStream(true);
        pb.redirectOutput(ProcessBuilder.Redirect.to(logFile));

        Map<String, String> env = pb.environment();
        env.put("PORT", String.valueOf(PORT));
        env.put("HOST", "127.0.0.1");
        env.put("NEST_DATA_DIR", new File(filesDir, "data").getAbsolutePath());
        env.put("HOME", filesDir.getAbsolutePath());
        env.put("TMPDIR", new File(filesDir, "tmp").getAbsolutePath());
        env.put("TZ", "Asia/Shanghai");
        env.put("SSL_CERT_FILE", new File(filesDir, "cacert.pem").getAbsolutePath());
        env.put("NODE_EXTRA_CA_CERTS", new File(filesDir, "cacert.pem").getAbsolutePath());
        env.put("NODE_OPTIONS", "--max-old-space-size=512");
        env.put("NEST_NO_AUTO_FETCH", "1");
        String oldPath = env.get("LD_LIBRARY_PATH");
        env.put("LD_LIBRARY_PATH", nativeDir + (oldPath == null || oldPath.isEmpty() ? "" : ":" + oldPath));

        java.lang.Process started = pb.start();
        nodeProcess = started;
        try {
            java.lang.reflect.Field pidField = started.getClass().getDeclaredField("pid");
            pidField.setAccessible(true);
            int pid = pidField.getInt(started);
            if (pid > 0) {
                writeSmallFile(new File(filesDir, "server.pid"), String.valueOf(pid));
            }
        } catch (Throwable ignored) {
        }
    }

    static boolean waitForServer(long timeoutMs) {
        long deadline = System.currentTimeMillis() + timeoutMs;
        while (System.currentTimeMillis() < deadline) {
            if (portOpen()) {
                return true;
            }
            try {
                java.lang.Process process = nodeProcess;
                if (process != null && !process.isAlive()) {
                    return false;
                }
            } catch (Exception ignored) {
            }
            try {
                Thread.sleep(180L);
            } catch (InterruptedException ignored) {
                return false;
            }
        }
        return portOpen();
    }

    static boolean portOpen() {
        try (Socket socket = new Socket()) {
            socket.connect(new InetSocketAddress("127.0.0.1", PORT), 300);
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    static String tailLog(Context context) {
        File logFile = new File(context.getFilesDir(), "server.log");
        if (!logFile.exists()) {
            return "";
        }
        try (RandomAccessFile raf = new RandomAccessFile(logFile, "r")) {
            long length = raf.length();
            long start = Math.max(0L, length - 4000L);
            raf.seek(start);
            byte[] tail = new byte[(int) (length - start)];
            raf.readFully(tail);
            String text = new String(tail, StandardCharsets.UTF_8).trim();
            return text.isEmpty() ? "" : "日志：\n" + text;
        } catch (Exception ignored) {
            return "";
        }
    }

    private static String readSmallFile(File file) {
        try (RandomAccessFile raf = new RandomAccessFile(file, "r")) {
            byte[] data = new byte[(int) Math.min(raf.length(), 512L)];
            raf.readFully(data);
            return new String(data, StandardCharsets.UTF_8);
        } catch (Exception ignored) {
            return "";
        }
    }

    private static void writeSmallFile(File file, String text) throws IOException {
        try (FileOutputStream out = new FileOutputStream(file)) {
            out.write(text.getBytes(StandardCharsets.UTF_8));
        }
    }

    private static void deleteRecursive(File file) {
        if (file == null || !file.exists()) {
            return;
        }
        if (file.isDirectory()) {
            File[] children = file.listFiles();
            if (children != null) {
                for (File child : children) {
                    deleteRecursive(child);
                }
            }
        }
        try {
            file.delete();
        } catch (Exception ignored) {
        }
    }
}