<?php

declare(strict_types=1);

namespace OCA\QrCode\Listener;

use OCA\Files\Event\LoadAdditionalScriptsEvent;
use OCA\QrCode\AppInfo\Application;
use OCP\EventDispatcher\Event;
use OCP\EventDispatcher\IEventListener;
use OCP\Util;

/**
 * @implements IEventListener<LoadAdditionalScriptsEvent>
 */
class LoadFilesScriptListener implements IEventListener {
    public function handle(Event $event): void {
        if (!$event instanceof LoadAdditionalScriptsEvent) {
            return;
        }
        // After files_sharing's scripts: its files_sharing_tab defines
        // OCA.Sharing.ShareTabSections, which qrcode-sharing registers with.
        Util::addScript(Application::APP_ID, 'qrcode-sharing', 'files_sharing');
    }
}
