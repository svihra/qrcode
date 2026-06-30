<?php

declare(strict_types=1);

namespace OCA\QrCode\Settings;

use OCA\QrCode\AppInfo\Application;
use OCA\QrCode\Service\PresetService;
use OCP\AppFramework\Http\TemplateResponse;
use OCP\AppFramework\Services\IInitialState;
use OCP\Settings\ISettings;

class Personal implements ISettings {
    public function __construct(
        private PresetService $presetService,
        private IInitialState $initialState,
        private ?string $userId,
    ) {
    }

    public function getForm(): TemplateResponse {
        $this->initialState->provideInitialState('presets', $this->presetService->getPresets($this->userId ?? ''));
        $this->initialState->provideInitialState('defaultPreset', $this->presetService->getDefaultPreset($this->userId ?? ''));
        $this->initialState->provideInitialState('size', $this->presetService->getSize($this->userId ?? ''));
        $this->initialState->provideInitialState('appearance', $this->presetService->getAppearance($this->userId ?? ''));
        return new TemplateResponse(Application::APP_ID, 'settings');
    }

    public function getSection(): string {
        return Application::APP_ID;
    }

    public function getPriority(): int {
        return 50;
    }
}
