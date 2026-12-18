package com.shuwo.nest;

import android.content.Context;
import android.content.Intent;

import com.xiaomi.mipush.sdk.ErrorCode;
import com.xiaomi.mipush.sdk.MiPushClient;
import com.xiaomi.mipush.sdk.MiPushCommandMessage;
import com.xiaomi.mipush.sdk.MiPushMessage;
import com.xiaomi.mipush.sdk.PushMessageReceiver;

import java.util.List;

/** Receives MiPush registration results and notification clicks. */
public class NestMiPushReceiver extends PushMessageReceiver {
    @Override
    public void onReceiveRegisterResult(Context context, MiPushCommandMessage message) {
        if (message == null) return;
        if (MiPushClient.COMMAND_REGISTER.equals(message.getCommand())) {
            List<String> args = message.getCommandArguments();
            if (message.getResultCode() == ErrorCode.SUCCESS && args != null && !args.isEmpty()) {
                NestPush.onRegistered(context, args.get(0));
            } else {
                NestPush.onRegisterFailed(context, message.getReason());
            }
        }
    }

    @Override
    public void onCommandResult(Context context, MiPushCommandMessage message) {
        if (message == null) return;
        if (MiPushClient.COMMAND_SET_ALIAS.equals(message.getCommand())) {
            boolean ok = message.getResultCode() == ErrorCode.SUCCESS;
            NestPush.onAliasResult(context, ok, message.getReason());
        }
    }

    @Override
    public void onNotificationMessageClicked(Context context, MiPushMessage message) {
        try {
            Intent intent = new Intent(context, MainActivity.class);
            intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            intent.putExtra("nest_open", "message");
            context.startActivity(intent);
        } catch (Throwable ignored) {
        }
    }

    @Override
    public void onNotificationMessageArrived(Context context, MiPushMessage message) {
        // 前台/后台收到通知消息时由 MIUI 通知栏负责展示，这里不需要额外处理。
    }
}
