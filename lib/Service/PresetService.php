<?php

declare(strict_types=1);

namespace OCA\QrCode\Service;

use OCA\QrCode\AppInfo\Application;
use OCP\IConfig;

class PresetService {
    private const CONFIG_KEY = 'presets';
    private const SIZE_KEY = 'size';
    private const APPEARANCE_KEY = 'appearance';
    private const COLOR_PATTERN = '/^#[0-9a-fA-F]{6}$/';
    private const MAX_PRESETS = 50;
    private const MAX_NAME_LENGTH = 64;
    public const DEFAULT_SIZE = 512;
    public const MIN_SIZE = 64;
    public const MAX_SIZE = 4096;
    public const DEFAULT_DARK = '#000000';
    public const DEFAULT_LIGHT = '#ffffff';
    public const DEFAULT_TRANSPARENT = true;
    public const DEFAULT_ERROR_LEVEL = 'M';
    private const ERROR_LEVELS = ['L', 'M', 'Q', 'H'];

    public function __construct(private IConfig $config) {
    }

    /**
     * The user's default appearance for new QR codes, with invalid or missing
     * fields replaced by defaults.
     *
     * @return array{dark: string, light: string, transparent: bool, errorLevel: string}
     */
    public function getAppearance(string $userId): array {
        $stored = json_decode(
            $this->config->getUserValue($userId, Application::APP_ID, self::APPEARANCE_KEY, '{}'),
            true,
        );
        return $this->sanitiseAppearance(is_array($stored) ? $stored : []);
    }

    /**
     * @param mixed $appearance
     * @return array{dark: string, light: string, transparent: bool, errorLevel: string}
     */
    public function saveAppearance(string $userId, $appearance): array {
        $clean = $this->sanitiseAppearance(is_array($appearance) ? $appearance : []);
        $this->config->setUserValue($userId, Application::APP_ID, self::APPEARANCE_KEY, json_encode($clean));
        return $clean;
    }

    /**
     * @param array<mixed> $appearance
     * @return array{dark: string, light: string, transparent: bool, errorLevel: string}
     */
    private function sanitiseAppearance(array $appearance): array {
        return [
            'dark' => $this->validColour($appearance['dark'] ?? null, self::DEFAULT_DARK),
            'light' => $this->validColour($appearance['light'] ?? null, self::DEFAULT_LIGHT),
            'transparent' => isset($appearance['transparent'])
                ? (bool)$appearance['transparent']
                : self::DEFAULT_TRANSPARENT,
            'errorLevel' => in_array($appearance['errorLevel'] ?? null, self::ERROR_LEVELS, true)
                ? $appearance['errorLevel']
                : self::DEFAULT_ERROR_LEVEL,
        ];
    }

    /**
     * @param mixed $colour
     */
    private function validColour($colour, string $fallback): string {
        if (is_string($colour) && preg_match(self::COLOR_PATTERN, $colour) === 1) {
            return strtolower($colour);
        }
        return $fallback;
    }

    /**
     * The user's default export size in pixels, clamped to the allowed range.
     */
    public function getSize(string $userId): int {
        $stored = (int)$this->config->getUserValue($userId, Application::APP_ID, self::SIZE_KEY, (string)self::DEFAULT_SIZE);
        return $this->clampSize($stored);
    }

    /**
     * @param mixed $size
     * @throws InvalidPresetException when the size is not an integer
     */
    public function saveSize(string $userId, $size): int {
        if (!is_int($size) && !(is_string($size) && ctype_digit($size))) {
            throw new InvalidPresetException('Size must be an integer.');
        }
        $clamped = $this->clampSize((int)$size);
        $this->config->setUserValue($userId, Application::APP_ID, self::SIZE_KEY, (string)$clamped);
        return $clamped;
    }

    private function clampSize(int $size): int {
        return max(self::MIN_SIZE, min(self::MAX_SIZE, $size));
    }

    /**
     * @return list<array{name: string, color: string}>
     */
    public function getPresets(string $userId): array {
        $stored = $this->config->getUserValue($userId, Application::APP_ID, self::CONFIG_KEY, '[]');
        $decoded = json_decode($stored, true);
        if (!is_array($decoded)) {
            return [];
        }
        return $this->sanitise($decoded);
    }

    /**
     * @param mixed $presets
     * @return list<array{name: string, color: string}>
     * @throws InvalidPresetException when the payload is not a valid preset list
     */
    public function savePresets(string $userId, $presets): array {
        if (!is_array($presets)) {
            throw new InvalidPresetException('Presets must be an array.');
        }
        if (count($presets) > self::MAX_PRESETS) {
            throw new InvalidPresetException('Too many presets.');
        }

        $clean = [];
        foreach ($presets as $preset) {
            $clean[] = $this->validatePreset($preset);
        }

        $this->config->setUserValue($userId, Application::APP_ID, self::CONFIG_KEY, json_encode($clean));
        return $clean;
    }

    /**
     * @param mixed $preset
     * @return array{name: string, color: string}
     * @throws InvalidPresetException
     */
    private function validatePreset($preset): array {
        if (!is_array($preset) || !isset($preset['name'], $preset['color'])) {
            throw new InvalidPresetException('Each preset needs a name and a color.');
        }
        if (!is_string($preset['name']) || !is_string($preset['color'])) {
            throw new InvalidPresetException('Preset name and color must be strings.');
        }

        $name = trim($preset['name']);
        if ($name === '' || mb_strlen($name) > self::MAX_NAME_LENGTH) {
            throw new InvalidPresetException('Preset name must be between 1 and ' . self::MAX_NAME_LENGTH . ' characters.');
        }
        if (preg_match(self::COLOR_PATTERN, $preset['color']) !== 1) {
            throw new InvalidPresetException('Preset color must be a #rrggbb hex value.');
        }

        return ['name' => $name, 'color' => strtolower($preset['color'])];
    }

    /**
     * Drop any stored entries that no longer satisfy the current rules.
     *
     * @param array<mixed> $presets
     * @return list<array{name: string, color: string}>
     */
    private function sanitise(array $presets): array {
        $clean = [];
        foreach ($presets as $preset) {
            try {
                $clean[] = $this->validatePreset($preset);
            } catch (InvalidPresetException) {
                continue;
            }
        }
        return $clean;
    }
}
