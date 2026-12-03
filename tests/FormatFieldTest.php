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
$expect('Q 2026💠12|03 K', Format::field('day', '2026-12-03', 'Q Y💠m|d K'));
$expect('Year 2026', Format::field('day', '2026-12-03', '\Y\e\a\r Y'));
$expect('1234.567', Format::field('day', '1234.567', '\Y | \m | \d'));
$expect('\2026', Format::field('day', '2026-12-03', '\\\\Y'));
$expect('1234.567', Format::field('day', '1234.567', '25'));
$expect('14:37', Format::field('clock', '14:37:59'));
$expect('01/01/1970', Format::field('day', 0));
$expect('01/01/1970', Format::field('day', '1234'));
$expect('01/01/1970 00:00:00.500000', Format::field('day', 0.5, 'd/m/Y H:i:s.u'));
$expect(Format::format('2026-12-03', true), Format::field('distance', '2026-12-03'));
$expect(Format::format(true, true), Format::field('distance', true));
$expect(Format::format('tomorrow', true), Format::field('day', 'tomorrow'));
$expect(Format::format(new DateInterval('PT5M'), true), Format::field('name', new DateInterval('PT5M')));
$expect('', Format::field('day', '0000-00-00'));
$expect('01234', Format::field('zip', '01234'));
$expect('2026-12-03', Format::field('day', '2026-12-03', 'text'));
$expect('00123', Format::field('distance', '00123', 'text'));
$expect('1234.567', Format::field('distance', '1234.567', 'caps'));
$expect('Venta mayoreo', Format::field('kind', 'venta_mayoreo'));
$expect('María José', Format::field('name', 'maría josé'));
$expect('CDMX', Format::field('initials', 'cdmx'));
$expect('ÁÉ', Format::field('initials', 'áé'));
$expect('&lt;b>', Format::field('zip', '<b>'));
$expect('<b>', Format::field('zip', '<b>', null, false));
$expect('<b>1.25</b>', Format::field('distance', '1.25', '"<b>"0.00"</b>"'));
$expect(Format::format('2026-12-03', true), Format::field('unconfigured', '2026-12-03'));
$expect(Format::$null, Format::field('distance', null));

Format::$fieldFormats['typo'] = 'QKJ';
$expect('cdmx', Format::field('initials', 'cdmx', 'capss'));
$expect('1234.567', Format::field('typo', '1234.567'));
$expect(Format::dateTime('2026-12-03', 'cap'), Format::field('initials', '2026-12-03', 'cap'));
$expect('  abc  ', Format::field('initials', '  abc  ', 'capss'));
$expect('1234', Format::field('distance', '1234', '#,##0.qq'));
$expect('1234', Format::field('unknown', '1234', ''));
$expect('&lt;b>', Format::field('initials', '<b>', 'capss'));
$expect('<b>', Format::field('initials', '<b>', 'capss', false));
$expect(Format::$null, Format::field('typo', null));
$expect(Format::format(1234.567, true), Format::field('typo', 1234.567));
$expect('CDMX', Format::field('typo', 'cdmx', 'caps'));

final class FormatFieldProbe extends Format {
    public static int $dateChecks = 0;

    protected static function isDateFormat(string $format): bool {
        ++self::$dateChecks;
        return parent::isDateFormat($format);
    }
}

$expect(Format::$null, FormatFieldProbe::field('day', null, 'Y'));
$expect('2026-12-03', FormatFieldProbe::field('day', '2026-12-03', 'text'));
$expect('01234', FormatFieldProbe::field('zip', '01234'));
$expect('1,234.57 km', FormatFieldProbe::field('distance', '1234.567'));
$expect(Format::format(true, true), FormatFieldProbe::field('day', true, 'Y'));
$expect('0', (string)FormatFieldProbe::$dateChecks);
$expect('2026', FormatFieldProbe::field('day', '2026-12-03', 'Y'));
$expect('1', (string)FormatFieldProbe::$dateChecks);

echo "Format::field() tests passed.\n";
