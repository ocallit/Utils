<?php
declare(strict_types=1);

require_once __DIR__ . '/../src/util/Format.php';

Format::$fieldFormats = [
    'distance' => '#,##0.00" km"',
    'rate' => '0.0000',
    'day' => 'd/m/Y',
    'clock' => 'H:i',
    'zip' => 'text',
    'kind' => 'label',
    'name' => 'title',
    'initials' => 'caps',
];

$expect = static function (string $expected, string $actual): void {
    if ($expected !== $actual) {
        throw new RuntimeException("Expected " . var_export($expected, true) . ", got " . var_export($actual, true));
    }
};

$expect('1,234.57 km', Format::field('distance', '1234.567'));
$expect('Km 1234.6', Format::field('distance', '1234.567', '"Km "0.0'));
$expect('1,234.57 km', Format::field('distance', '1234.567'));
$expect('17.1235', Format::field('rate', '17.12345'));
$expect('123,456,789,012,345,678,901,234,567,890.13 km',
    Format::field('distance', '123456789012345678901234567890.125'));
$expect('03/12/2026', Format::field('day', '2026-12-03'));
$expect('20261203', Format::field('day', new DateTimeImmutable('2026-12-03'), 'Ymd'));
$expect('14:37', Format::field('clock', '14:37:59'));
$expect('1234', Format::field('day', '1234'));
$expect('', Format::field('day', '0000-00-00'));
$expect('01234', Format::field('zip', '01234'));
$expect('Venta mayoreo', Format::field('kind', 'venta_mayoreo'));
$expect('María José', Format::field('name', 'maría josé'));
$expect('CDMX', Format::field('initials', 'cdmx'));
$expect('ÁÉ', Format::field('initials', 'áé'));
$expect('&lt;b>', Format::field('zip', '<b>'));
$expect('<b>', Format::field('zip', '<b>', null, false));
$expect('<b>1.25</b>', Format::field('distance', '1.25', '"<b>"0.00"</b>"'));
$expect(Format::format('2026-12-03', true), Format::field('unconfigured', '2026-12-03'));
$expect(Format::$null, Format::field('distance', null));

Format::$fieldFormats['typo'] = 'cpas';
$failures = [
    ['initials', 'cdmx', 'capss', 'capss'],
    ['initials', new DateTimeImmutable('2026-12-03'), 'cap', 'cap'],
    ['typo', null, null, 'cpas'],
    ['distance', '1234', '#,##0.xx', '#,##0.xx'],
    ['unknown', '1234', '', ''],
];

foreach ($failures as [$fieldName, $value, $format, $badFormat]) {
    try {
        Format::field($fieldName, $value, $format);
        throw new RuntimeException("Invalid format accepted for '$fieldName'.");
    } catch (InvalidArgumentException $e) {
        if (!str_contains($e->getMessage(), "'$badFormat'")
            || !str_contains($e->getMessage(), "'$fieldName'")) {
            throw new RuntimeException("Error did not identify the format and field.", 0, $e);
        }
    }
}
$expect('CDMX', Format::field('typo', 'cdmx', 'caps'));

echo "Format::field() tests passed.\n";
