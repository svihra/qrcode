<?php

declare(strict_types=1);

namespace OCA\QrCode\Service;

use OCA\QrCode\AppInfo\Application;
use OCP\IConfig;

class PresetService {
    private const CONFIG_KEY = 'presets';
    private const SIZE_KEY = 'size';
    private const APPEARANCE_KEY = 'appearance';
    private const DEFAULT_PRESET_KEY = 'defaultPreset';
    private const COLOR_PATTERN = '/^#[0-9a-fA-F]{6}$/';
    private const MAX_PRESETS = 50;
    private const MAX_NAME_LENGTH = 64;
    public const DEFAULT_SIZE = 512;
    public const MIN_SIZE = 64;
    public const MAX_SIZE = 4096;
    public const DEFAULT_FOREGROUND = '#000000';
    public const DEFAULT_BACKGROUND = '#ffffff';
    public const DEFAULT_PRESET_NAME = 'Black';
    public const DEFAULT_TRANSPARENT = true;
    public const DEFAULT_ERROR_LEVEL = 'M';
    private const ERROR_LEVELS = ['L', 'M', 'Q', 'H'];

    public function __construct(private IConfig $config) {
    }

    /**
     * The seeded preset used when a user has none.
     *
     * @return array{name: string, foreground: string, background: string}
     */
    private function seedPreset(): array {
        return [
            'name' => self::DEFAULT_PRESET_NAME,
            'foreground' => self::DEFAULT_FOREGROUND,
            'background' => self::DEFAULT_BACKGROUND,
        ];
    }

    /**
     * The user's default appearance for new QR codes (transparency + error
     * correction only; starting colours come from the default preset).
     *
     * @return array{transparent: bool, errorLevel: string}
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
     * @return array{transparent: bool, errorLevel: string}
     */
    public function saveAppearance(string $userId, $appearance): array {
        $clean = $this->sanitiseAppearance(is_array($appearance) ? $appearance : []);
        $this->config->setUserValue($userId, Application::APP_ID, self::APPEARANCE_KEY, json_encode($clean));
        return $clean;
    }

    /**
     * @param array<mixed> $appearance
     * @return array{transparent: bool, errorLevel: string}
     */
    private function sanitiseAppearance(array $appearance): array {
        return [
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
        if (!$this->isInteger($size)) {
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
     * @param mixed $value
     */
    private function isInteger($value): bool {
        return is_int($value) || (is_string($value) && ctype_digit($value));
    }

    /**
     * Save the fields of one settings request. A null field keeps its stored
     * value. Every type is checked before the first write, so a request with
     * a wrongly typed field changes nothing.
     *
     * @param mixed $presets
     * @param mixed $defaultPreset
     * @param mixed $size
     * @param mixed $appearance
     * @return array{presets: list<array{name: string, foreground: string, background: string}>, defaultPreset: int, size: int, appearance: array{transparent: bool, errorLevel: string}}
     * @throws InvalidPresetException when a field has the wrong type or a preset is invalid
     */
    public function saveSettings(string $userId, $presets, $defaultPreset, $size, $appearance): array {
        if ($size !== null && !$this->isInteger($size)) {
            throw new InvalidPresetException('Size must be an integer.');
        }
        if ($defaultPreset !== null && !$this->isInteger($defaultPreset)) {
            throw new InvalidPresetException('Default preset must be an integer.');
        }
        if ($appearance !== null && (!is_array($appearance) || ($appearance !== [] && array_is_list($appearance)))) {
            throw new InvalidPresetException('Appearance must be an object.');
        }
        // savePresets validates the whole list before it writes; the saves
        // after it cannot fail once the checks above passed.
        $savedPresets = $presets === null
            ? $this->getPresets($userId)
            : $this->savePresets($userId, $presets);
        // Clamp the default against the freshly saved preset list.
        return [
            'presets' => $savedPresets,
            'defaultPreset' => $defaultPreset === null
                ? $this->getDefaultPreset($userId)
                : $this->saveDefaultPreset($userId, $defaultPreset),
            'size' => $size === null
                ? $this->getSize($userId)
                : $this->saveSize($userId, $size),
            'appearance' => $appearance === null
                ? $this->getAppearance($userId)
                : $this->saveAppearance($userId, $appearance),
        ];
    }

    /**
     * The user's presets, migrating the legacy {name,color} shape and seeding a
     * built-in Black preset when none are stored.
     *
     * @return list<array{name: string, foreground: string, background: string}>
     */
    public function getPresets(string $userId): array {
        $decoded = json_decode(
            $this->config->getUserValue($userId, Application::APP_ID, self::CONFIG_KEY, '[]'),
            true,
        );
        $clean = is_array($decoded) ? $this->sanitise($decoded) : [];
        if (count($clean) === 0) {
            return [$this->seedPreset()];
        }
        return $clean;
    }

    /**
     * The index of the default preset, always pointing at an existing preset.
     */
    public function getDefaultPreset(string $userId): int {
        $count = count($this->getPresets($userId));
        $stored = (int)$this->config->getUserValue($userId, Application::APP_ID, self::DEFAULT_PRESET_KEY, '0');
        if ($stored < 0 || $stored >= $count) {
            return 0;
        }
        return $stored;
    }

    /**
     * @param mixed $presets
     * @return list<array{name: string, foreground: string, background: string}>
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
        if (count($clean) === 0) {
            $clean = [$this->seedPreset()];
        }

        $this->config->setUserValue($userId, Application::APP_ID, self::CONFIG_KEY, json_encode($clean));
        return $clean;
    }

    /**
     * Persist which preset is the default, clamped to a valid index.
     */
    public function saveDefaultPreset(string $userId, $index): int {
        $count = count($this->getPresets($userId));
        $value = $this->isInteger($index) ? (int)$index : 0;
        if ($value < 0 || $value >= $count) {
            $value = 0;
        }
        $this->config->setUserValue($userId, Application::APP_ID, self::DEFAULT_PRESET_KEY, (string)$value);
        return $value;
    }

    /**
     * Accepts the new {name,foreground,background} shape and migrates the legacy
     * {name,color} shape (color -> foreground, background defaults to white).
     *
     * @param mixed $preset
     * @return array{name: string, foreground: string, background: string}
     * @throws InvalidPresetException
     */
    private function validatePreset($preset): array {
        if (!is_array($preset) || !isset($preset['name'])) {
            throw new InvalidPresetException('Each preset needs a name.');
        }
        if (!is_string($preset['name'])) {
            throw new InvalidPresetException('Preset name must be a string.');
        }

        $name = trim($preset['name']);
        if ($name === '' || mb_strlen($name) > self::MAX_NAME_LENGTH) {
            throw new InvalidPresetException('Preset name must be between 1 and ' . self::MAX_NAME_LENGTH . ' characters.');
        }

        $foreground = $preset['foreground'] ?? $preset['color'] ?? null;
        $background = $preset['background'] ?? self::DEFAULT_BACKGROUND;
        if (!is_string($foreground) || preg_match(self::COLOR_PATTERN, $foreground) !== 1) {
            throw new InvalidPresetException('Preset foreground must be a #rrggbb hex value.');
        }
        if (!is_string($background) || preg_match(self::COLOR_PATTERN, $background) !== 1) {
            throw new InvalidPresetException('Preset background must be a #rrggbb hex value.');
        }

        return [
            'name' => $name,
            'foreground' => strtolower($foreground),
            'background' => strtolower($background),
        ];
    }

    /**
     * Drop any stored entries that no longer satisfy the current rules.
     *
     * @param array<mixed> $presets
     * @return list<array{name: string, foreground: string, background: string}>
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
