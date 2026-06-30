<?php

declare(strict_types=1);

namespace OCA\QrCode\Controller;

use OCA\QrCode\AppInfo\Application;
use OCA\QrCode\Service\PresetService;
use OCP\AppFramework\Controller;
use OCP\AppFramework\Http\Attribute\FrontpageRoute;
use OCP\AppFramework\Http\Attribute\NoAdminRequired;
use OCP\AppFramework\Http\Attribute\NoCSRFRequired;
use OCP\AppFramework\Http\TemplateResponse;
use OCP\AppFramework\Services\IInitialState;
use OCP\IRequest;

class PageController extends Controller {
    public function __construct(
        IRequest $request,
        private IInitialState $initialState,
        private PresetService $presetService,
        private ?string $userId,
    ) {
        parent::__construct(Application::APP_ID, $request);
    }

    #[NoAdminRequired]
    #[NoCSRFRequired]
    #[FrontpageRoute(verb: 'GET', url: '/')]
    public function index(): TemplateResponse {
        $this->initialState->provideInitialState('presets', $this->presetService->getPresets($this->userId ?? ''));
        $this->initialState->provideInitialState('defaultPreset', $this->presetService->getDefaultPreset($this->userId ?? ''));
        $this->initialState->provideInitialState('size', $this->presetService->getSize($this->userId ?? ''));
        $this->initialState->provideInitialState('appearance', $this->presetService->getAppearance($this->userId ?? ''));
        return new TemplateResponse(Application::APP_ID, 'index');
    }
}
