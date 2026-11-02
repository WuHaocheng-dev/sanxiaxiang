package com.sanxiaxiang.app;

import android.os.Bundle;
import android.webkit.WebView;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    /** 上次按返回键的时间：用于「再按一次退出」的两秒窗口 */
    private long lastBackAt = 0L;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // 注册应用内更新插件（下载安装包 + 调起系统安装器）
        registerPlugin(AppUpdaterPlugin.class);
        super.onCreate(savedInstanceState);
    }

    /**
     * 硬件返回键交给前端路由处理。
     *
     * 之前没有覆写这个方法，安卓默认行为就是 finish() —— 用户在「队伍详情」「帖子详情」
     * 里按一下返回，整个 App 直接退出，所以测评会写「一按返回键就退出」。
     *
     * 现在的规则：
     *   ① 前端还有上一页 → 前端 router.back() 并返回 true；
     *   ② 已在底部导航的一级页 → 返回 false，这里做「再按一次退出」，
     *      两秒内再按才真的退出，避免误触。
     */
    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView == null) {
            super.onBackPressed();
            return;
        }
        webView.evaluateJavascript(
            "(function(){try{return (window.__appBack && window.__appBack()) ? 'handled' : 'exit';}catch(e){return 'exit';}})()",
            value -> {
                if (value != null && value.contains("handled")) {
                    lastBackAt = 0L;
                    return;
                }
                long now = System.currentTimeMillis();
                if (now - lastBackAt < 2000L) {
                    finish();
                } else {
                    lastBackAt = now;
                    webView.evaluateJavascript("window.__toastBack && window.__toastBack()", null);
                }
            }
        );
    }
}
