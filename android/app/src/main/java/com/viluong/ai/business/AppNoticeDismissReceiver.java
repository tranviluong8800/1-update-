package com.viluong.ai.business;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

public final class AppNoticeDismissReceiver extends BroadcastReceiver {
    public static final String ACTION_DISMISS = "com.viluong.ai.business.APP_NOTICE_DISMISS";
    @Override public void onReceive(Context context, Intent intent) {
        if (intent != null && ACTION_DISMISS.equals(intent.getAction())) AppNoticeLiveUpdate.cancel(context);
    }
}
