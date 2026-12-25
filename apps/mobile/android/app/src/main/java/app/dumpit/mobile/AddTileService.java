package app.dumpit.mobile;

import android.annotation.SuppressLint;
import android.app.PendingIntent;
import android.content.Intent;
import android.os.Build;
import android.service.quicksettings.Tile;
import android.service.quicksettings.TileService;

public class AddTileService extends TileService {

    @Override
    public void onStartListening() {
        getQsTile().setState(Tile.STATE_INACTIVE); // otherwise it looks unavailable
        getQsTile().updateTile();
    }

    @Override
    @SuppressLint("StartActivityAndCollapseDeprecated")
    @SuppressWarnings("deprecation")
    public void onClick() {
        Intent intent = MainActivity.open(this, "dumpit://addtask");
        if (Build.VERSION.SDK_INT >= 34) startActivityAndCollapse(PendingIntent.getActivity(this, 0, intent, PendingIntent.FLAG_IMMUTABLE));
        else startActivityAndCollapse(intent);
    }
}
