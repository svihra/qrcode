<?php

declare(strict_types=1);

namespace OCA\QrCode\Controller;

use OCA\QrCode\AppInfo\Application;
use OCA\QrCode\Service\InvalidPresetException;
use OCA\QrCode\Service\PresetService;
use OCP\AppFramework\Controller;
use OCP\AppFramework\Http;
use OCP\AppFramework\Http\Attribute\FrontpageRoute;
use OCP\AppFramework\Http\Attribute\NoAdminRequired;
use OCP\AppFramework\Http\JSONResponse;
use OCP\IRequest;

class PresetController extends Controller {
    public function __construct(
        IRequest $request,
        private PresetService $presetService,
        private ?string $userId,
    ) {
        parent::__construct(Application::APP_ID, $request);
    }

    #[NoAdminRequired]
    #[FrontpageRoute(verb: 'GET', url: '/presets')]
    public function index(): JSONResponse {
        return new JSONResponse($this->presetService->getPresets($this->userId ?? ''));
    }

    #[NoAdminRequired]
    #[FrontpageRoute(verb: 'PUT', url: '/presets')]
    public function update(array $presets = []): JSONResponse {
        try {
            $saved = $this->presetService->savePresets($this->userId ?? '', $presets);
        } catch (InvalidPresetException $exception) {
            return new JSONResponse(['message' => $exception->getMessage()], Http::STATUS_BAD_REQUEST);
        }
        return new JSONResponse($saved);
    }
}
