package dev.jagent.desktop;

import dev.jagent.business.OperationPanel;
import javax.swing.JComponent;
import java.util.Map;

/**
 * Optional native view for one declared operation panel. Called on the Swing event thread.
 * The host provides lifecycle, trace, cancellation, approval and result display.
 */
public interface PanelRenderer {
    String panelId();

    JComponent render(OperationPanel.View view, Actions actions);

    interface Actions {
        void submit(String actionId, Map<String, String> fields);
        void refresh();
        /** Discard previous results when the user changes selection or input. */
        void changed();
        /** The registration is scoped to this rendering. Disable your controls while busy. */
        void onRunning(java.util.function.Consumer<Boolean> listener);
    }
}
