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
        Util::addScript(Application::APP_ID, 'qrcode-files');
        Util::addScript(Application::APP_ID, 'qrcode-sharing');
    }
}
