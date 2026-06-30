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

    #[NoAdminRequired]
    #[FrontpageRoute(verb: 'PUT', url: '/presets')]
    public function update(array $presets = [], ?int $size = null, ?array $appearance = null, ?int $defaultPreset = null): JSONResponse {
        $userId = $this->userId ?? '';
        try {
            $savedPresets = $this->presetService->savePresets($userId, $presets);
            // Clamp the default against the freshly-saved preset list.
            $savedDefault = $defaultPreset === null
                ? $this->presetService->getDefaultPreset($userId)
                : $this->presetService->saveDefaultPreset($userId, $defaultPreset);
            $savedSize = $size === null
                ? $this->presetService->getSize($userId)
                : $this->presetService->saveSize($userId, $size);
            $savedAppearance = $appearance === null
                ? $this->presetService->getAppearance($userId)
                : $this->presetService->saveAppearance($userId, $appearance);
        } catch (InvalidPresetException $exception) {
            return new JSONResponse(['message' => $exception->getMessage()], Http::STATUS_BAD_REQUEST);
        }
        return new JSONResponse([
            'presets' => $savedPresets,
            'defaultPreset' => $savedDefault,
            'size' => $savedSize,
            'appearance' => $savedAppearance,
        ]);
    }
}
