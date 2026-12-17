package com.sanxiaxiang.app;

import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * 应用内更新：下载安装包 → 交给系统安装器。
 *
 * 为什么不用浏览器下载：
 *   Android WebView 默认没有 DownloadListener，点链接既不下载也不报错，
 *   用户只会看到「点了没反应」。这里用原生下载 + FileProvider 调起安装器，
 *   才是应用内更新该有的样子。
 *
 * 安全边界：
 *   - 只允许 https，且只写入应用私有目录（getExternalFilesDir），
 *     不申请任何存储权限；
 *   - 不自动安装：必须用户点「立即安装」才调起系统安装界面，
 *     真正的安装确认仍然发生在系统弹窗里，应用无法绕过。
 */
@CapacitorPlugin(name = "AppUpdater")
public class AppUpdaterPlugin extends Plugin {

    private volatile boolean downloading = false;

    /** 当前系统是否允许本应用"安装未知来源应用"（Android 8.0+） */
    @PluginMethod
    public void canInstall(PluginCall call) {
        JSObject ret = new JSObject();
        boolean allowed = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            allowed = getContext().getPackageManager().canRequestPackageInstalls();
        }
        ret.put("allowed", allowed);
        call.resolve(ret);
    }

    /** 跳到系统的"安装未知应用"授权页 —— 用户手动打开开关 */
    @PluginMethod
    public void openInstallSettings(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Intent intent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES);
            intent.setData(Uri.parse("package:" + getContext().getPackageName()));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
        }
        call.resolve();
    }

    /**
     * 下载安装包到应用私有目录。
     * 每 500ms 通过 notifyListeners 推一次进度，成功后回调文件路径。
     */
    @PluginMethod
    public void download(PluginCall call) {
        final String url = call.getString("url");
        final String fileName = call.getString("fileName", "update.apk");

        if (url == null || !url.startsWith("https://")) {
            call.reject("更新地址必须是 https");
            return;
        }
        if (downloading) {
            call.reject("已有下载任务在进行");
            return;
        }

        final File dir = new File(getContext().getExternalFilesDir(null), "updates");
        if (!dir.exists() && !dir.mkdirs()) {
            call.reject("无法创建下载目录");
            return;
        }
        final File target = new File(dir, fileName);

        downloading = true;
        new Thread(() -> {
            HttpURLConnection conn = null;
            try {
                // 已有同版本安装包就直接复用，避免重复消耗流量
                if (target.exists() && target.length() > 1024 * 1024) {
                    JSObject cached = new JSObject();
                    cached.put("path", target.getAbsolutePath());
                    cached.put("cached", true);
                    call.resolve(cached);
                    downloading = false;
                    return;
                }

                URL u = new URL(url);
                conn = (HttpURLConnection) u.openConnection();
                conn.setConnectTimeout(15000);
                conn.setReadTimeout(30000);
                conn.setInstanceFollowRedirects(true);
                conn.connect();

                int code = conn.getResponseCode();
                if (code != HttpURLConnection.HTTP_OK) {
                    call.reject("下载失败：HTTP " + code);
                    downloading = false;
                    return;
                }
                final long total = conn.getContentLengthLong();

                try (InputStream in = conn.getInputStream();
                     FileOutputStream out = new FileOutputStream(target)) {
                    byte[] buf = new byte[64 * 1024];
                    long done = 0;
                    long last = 0;
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        out.write(buf, 0, n);
                        done += n;
                        long now = System.currentTimeMillis();
                        if (now - last > 400) {
                            last = now;
                            JSObject p = new JSObject();
                            p.put("percent", total > 0 ? (int) (done * 100 / total) : -1);
                            p.put("transferred", done);
                            p.put("total", total);
                            notifyListeners("progress", p);
                        }
                    }
                }

                JSObject ret = new JSObject();
                ret.put("path", target.getAbsolutePath());
                ret.put("size", target.length());
                call.resolve(ret);
            } catch (Exception e) {
                if (target.exists()) target.delete();
                call.reject("下载失败：" + e.getMessage());
            } finally {
                if (conn != null) conn.disconnect();
                downloading = false;
            }
        }).start();
    }

    /** 调起系统安装界面。真正的安装确认由系统负责，应用无法静默安装。 */
    @PluginMethod
    public void install(PluginCall call) {
        String path = call.getString("path");
        Uri uri;

        try {
            if (path != null && !path.isEmpty()) {
                File file = new File(path);
                if (!file.exists()) {
                    call.reject("安装包不存在，请重新下载");
                    return;
                }
                uri = FileProvider.getUriForFile(
                        getContext(),
                        getContext().getPackageName() + ".fileprovider",
                        file);
            } else {
                File dir = new File(getContext().getExternalFilesDir(null), "updates");
                File[] files = dir.listFiles((d, name) -> name.endsWith(".apk"));
                if (files == null || files.length == 0) {
                    call.reject("没有找到已下载的安装包");
                    return;
                }
                File latest = files[0];
                for (File f : files) if (f.lastModified() > latest.lastModified()) latest = f;
                uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", latest);
            }

            Intent intent = new Intent(Intent.ACTION_VIEW);
            intent.setDataAndType(uri, "application/vnd.android.package-archive");
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("无法启动安装：" + e.getMessage());
        }
    }

    /** 清掉已下载的旧包，避免占用空间 */
    @PluginMethod
    public void clearCache(PluginCall call) {
        File dir = new File(getContext().getExternalFilesDir(null), "updates");
        File[] files = dir.listFiles();
        if (files != null) for (File f : files) f.delete();
        call.resolve();
    }
}
