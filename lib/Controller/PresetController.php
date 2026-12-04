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
        $userId = $this->userId ?? '';
        return new JSONResponse([
            'presets' => $this->presetService->getPresets($userId),
            'defaultPreset' => $this->presetService->getDefaultPreset($userId),
            'size' => $this->presetService->getSize($userId),
            'appearance' => $this->presetService->getAppearance($userId),
        ]);
    }

    // The parameters stay untyped on purpose: the framework casts an int-typed
    // value ("abc" becomes 0) and NC 30 answers 500 when a string meets an
    // array type. PresetService checks each type and answers with a message.
    #[NoAdminRequired]
    #[FrontpageRoute(verb: 'PUT', url: '/presets')]
    public function update($presets = null, $size = null, $appearance = null, $defaultPreset = null): JSONResponse {
        $userId = $this->userId ?? '';
        try {
            $saved = $this->presetService->saveSettings($userId, $presets, $defaultPreset, $size, $appearance);
        } catch (InvalidPresetException $exception) {
            return new JSONResponse(['message' => $exception->getMessage()], Http::STATUS_BAD_REQUEST);
        }
        return new JSONResponse($saved);
    }
}
