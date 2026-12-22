<?php

declare(strict_types=1);

use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\Attributes\Group;
use PHPUnit\Framework\Attributes\RequiresPhp;
use PHPUnit\Framework\Attributes\RequiresPhpExtension;
use PHPUnit\Framework\TestCase;

/**
 * PHPUnit 13.5 test suite for ToCode (PHP 8.4+).
 *
 * Organized into three groups:
 * - expected:       broad, realistic usage across all supported types and APIs
 * - edge-cases:     boundary conditions, escaping traps, collisions, and recursion limits
 * - invalid-inputs: strict type errors, unsupported runtime types, and malformed inputs
 */
#[CoversClass(ToCode::class)]
#[RequiresPhp('>= 8.4.0')]
final class ToCodeTest extends TestCase {
    private string $originalNl;
    private string $originalTab;

    protected function setUp(): void {
        parent::setUp();
        $this->originalNl = ToCode::$nl;
        $this->originalTab = ToCode::$tab;
        ToCode::$nl = "\r\n";
        ToCode::$tab = "\t";
    }

    protected function tearDown(): void {
        ToCode::$nl = $this->originalNl;
        ToCode::$tab = $this->originalTab;
        parent::tearDown();
    }

    // =========================================================================
    // 1. EXPECTED USAGE
    // =========================================================================

    #[Group('expected')]
    #[DataProvider('provideExpectedScalars')]
    public function testCodeWithScalarsAndNull(mixed $value, string $expected): void {
        $generated = ToCode::code($value);

        $this->assertSame($expected, $generated);
        $this->assertRoundTrips($value, $generated);
    }

    /**
     * @return iterable<non-empty-string, array{mixed, string}>
     */
    public static function provideExpectedScalars(): iterable {
        yield 'null' => [null, 'null'];
        yield 'bool true' => [true, 'true'];
        yield 'bool false' => [false, 'false'];
        yield 'int zero' => [0, '0'];
        yield 'int positive' => [42, '42'];
        yield 'int negative' => [-12345, '-12345'];
        yield 'float standard' => [3.14, '3.14'];
        yield 'float negative' => [-0.25, '-0.25'];
        yield 'float whole number keeps float type' => [1.0, '1.0'];
        yield 'float zero keeps float type' => [0.0, '0.0'];
    }

    #[Group('expected')]
    #[DataProvider('provideExpectedShortStrings')]
    public function testCodeWithShortStrings(string $value, string $expected): void {
        $generated = ToCode::code($value);

        $this->assertSame($expected, $generated);
        $this->assertRoundTrips($value, $generated);
    }

    /**
     * @return iterable<non-empty-string, array{string, string}>
     */
    public static function provideExpectedShortStrings(): iterable {
        yield 'empty string (1.1)' => ['', '""'];
        yield 'plain ASCII (1.1)' => ['hello world', '"hello world"'];
        yield 'UTF-8 accents and emoji (1.1)' => ['México 🚀 café', '"México 🚀 café"'];
        yield 'single quotes only wrapped in double quotes (1.1)' => ["it's a developer's tool", '"it\'s a developer\'s tool"'];
        yield 'double quotes only wrapped in single quotes (1.2)' => ['He said "hello"', '\'He said "hello"\''];
        yield 'many double quotes with no single quotes (1.2)' => ['"a" "b" "c" "d"', '\'"a" "b" "c" "d"\''];
        yield 'both quotes with 1 double quote uses double quotes (1.3)' => ["it's 5\" wide", '"it\'s 5\\" wide"'];
        yield 'both quotes with 2 double quotes uses double quotes (1.3)' => ["it's \"very\" clean", '"it\'s \\"very\\" clean"'];
        yield 'both quotes with 3 double and 1 single uses single quotes (1.4)' => ['"a" "b" "c" it\'s', '\'"a" "b" "c" it\\\'s\''];
        yield 'both quotes with 4 double and 2 single uses single quotes (1.4)' => ['"a" "b" \'c\'', '\'"a" "b" \\\'c\\\'\''];
        yield 'short string with dollar sign escaped in double quotes (1.1)' => ['Price is $100', '"Price is \$100"'];
        yield 'short string with backslash escaped in double quotes (1.1)' => ['C:\Users\dev', '"C:\\\\Users\\\\dev"'];
    }

    #[Group('expected')]
    #[DataProvider('provideExpectedNowdocStrings')]
    public function testCodeWithLongMultilineAndQuoteHeavyStrings(string $value, string $expected): void {
        $generated = ToCode::code($value);

        $this->assertSame($expected, $generated);
        $this->assertRoundTrips($value, $generated);
    }

    /**
     * @return iterable<non-empty-string, array{string, string}>
     */
    public static function provideExpectedNowdocStrings(): iterable {
        $long = str_repeat('a', 100);
        yield 'long single-line string uses Nowdoc' => [
            $long,
            "<<<'STR'\r\n{$long}\r\nSTR",
        ];

        $multilineLf = "Line one\nLine two\nLine three";
        yield 'multiline LF string uses Nowdoc' => [
            $multilineLf,
            "<<<'STR'\r\n{$multilineLf}\r\nSTR",
        ];

        $multilineCrlf = "First\r\nSecond";
        yield 'multiline CRLF string uses Nowdoc' => [
            $multilineCrlf,
            "<<<'STR'\r\n{$multilineCrlf}\r\nSTR",
        ];

        $quoteHeavy = '"a" "b" \'c\' \'d\'';
        yield 'short string with >= 3 of both quotes uses Nowdoc' => [
            $quoteHeavy,
            "<<<'STR'\r\n{$quoteHeavy}\r\nSTR",
        ];

        $withDollar = "Hello \$user\nPath C:\\bin";
        yield 'multiline Nowdoc preserves dollar and backslash literally' => [
            $withDollar,
            "<<<'STR'\r\n{$withDollar}\r\nSTR",
        ];
    }

    #[Group('expected')]
    #[DataProvider('provideExpectedJsonStrings')]
    public function testCodeWithJsonStrings(string $json): void {
        $generated = ToCode::code($json);

        $this->assertStringStartsWith("json_encode(json_decode(<<<'JSON'", $generated);
        $this->assertStringEndsWith('JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)', $generated);
        $this->assertRoundTrips($json, $generated);
    }

    /**
     * @return iterable<non-empty-string, array{string}>
     */
    public static function provideExpectedJsonStrings(): iterable {
        yield 'compact JSON object' => ['{"name":"José","active":true,"count":3}'];
        yield 'compact JSON object with URL slashes' => ['{"url":"https://example.com/a/b","tag":"v2"}'];
        yield 'compact JSON array of objects' => ['[{"id":1,"label":"one"},{"id":2,"label":"two"}]'];
        yield 'compact JSON array of primitives' => ['[1,2,3,"four",null,false]'];
        yield 'nested JSON object' => ['{"db":{"host":"localhost","port":5432},"flags":["a","b"]}'];
    }

    #[Group('expected')]
    #[DataProvider('provideExpectedStatementForms')]
    public function testCodeStatementForms(
        mixed $value,
        string $variable,
        bool $return,
        string $expected,
    ): void {
        $generated = ToCode::code($value, variable: $variable, return: $return);

        $this->assertSame($expected, $generated);
    }

    /**
     * @return iterable<non-empty-string, array{mixed, string, bool, string}>
     */
    public static function provideExpectedStatementForms(): iterable {
        yield 'bare expression' => [42, '', false, '42'];
        yield 'variable assignment' => [42, 'answer', false, '$answer = 42;'];
        yield 'variable assignment with leading dollar' => [42, '$answer', false, '$answer = 42;'];
        yield 'return bare expression' => [42, '', true, 'return 42;'];
        yield 'return with variable assignment' => [42, 'data', true, 'return $data = 42;'];
        yield 'function call ending with (' => ['hello', 'process(', false, 'process("hello");'];
        yield 'function call ending with ()' => ['hello', 'process()', false, 'process("hello");'];
        yield 'return function call ending with (' => ['hello', 'process(', true, 'return process("hello");'];
        yield 'return function call ending with ()' => ['hello', 'funname()', true, 'return funname("hello");'];
        yield 'method call ending with ()' => [10, '$service->set()', false, '$service->set(10);'];
        yield 'return method call ending with (' => [10, '$service->set(', true, 'return $service->set(10);'];
        yield 'array return with variable' => [
            ['a' => 1],
            'cfg',
            true,
            "return \$cfg = [\r\n\t\"a\" => 1,\r\n];",
        ];
        yield 'array inside function call ()' => [
            ['a' => 1],
            'load()',
            false,
            "load([\r\n\t\"a\" => 1,\r\n]);",
        ];
    }

    #[Group('expected')]
    #[DataProvider('provideExpectedVariableWrapper')]
    public function testVariableWrapper(
        string $name,
        mixed $value,
        array $comments,
        string $expected,
    ): void {
        $this->assertSame($expected, ToCode::variable($name, $value, $comments));
    }

    /**
     * @return iterable<non-empty-string, array{string, mixed, array<int|string, mixed>, string}>
     */
    public static function provideExpectedVariableWrapper(): iterable {
        yield 'scalar assignment' => ['count', 7, [], '$count = 7;'];
        yield 'strips leading dollar' => ['$count', 7, [], '$count = 7;'];
        yield 'callable ending with ()' => [
            'register()',
            ['a', 'b'],
            [],
            "register([\r\n\t\"a\",\r\n\t\"b\",\r\n]);",
        ];
        yield 'scalar with comment' => [
            'timeout',
            30,
            ['timeout' => 'seconds'],
            '$timeout = 30; // seconds',
        ];
    }

    #[Group('expected')]
    #[DataProvider('provideExpectedReturnWrapper')]
    public function testReturnWrapper(
        mixed $value,
        array $comments,
        string $expected,
    ): void {
        $this->assertSame($expected, ToCode::return($value, $comments));
    }

    /**
     * @return iterable<non-empty-string, array{mixed, array<int|string, mixed>, string}>
     */
    public static function provideExpectedReturnWrapper(): iterable {
        yield 'scalar return' => ['ok', [], 'return "ok";'];
        yield 'array return with comments' => [
            ['host' => 'localhost'],
            ['host' => 'DB host'],
            "return [\r\n\t\"host\" => \"localhost\", // DB host\r\n];",
        ];
    }

    #[Group('expected')]
    #[DataProvider('provideExpectedDumpCases')]
    public function testDumpEchoesGeneratedCode(
        mixed $value,
        string $variable,
        array $comments,
        string $expectedOutput,
    ): void {
        $this->expectOutputString($expectedOutput);

        ToCode::dump($value, variable: $variable, comments: $comments);
    }

    /**
     * @return iterable<non-empty-string, array{mixed, string, array<int|string, mixed>, string}>
     */
    public static function provideExpectedDumpCases(): iterable {
        yield 'bare scalar' => [123, '', [], '123'];
        yield 'variable assignment' => ['hi', 'greeting', [], '$greeting = "hi";'];
        yield 'callable wrapper' => [true, 'enable()', [], 'enable(true);'];
        yield 'array with comment' => [
            ['debug' => false],
            'config',
            ['debug' => 'production default'],
            "\$config = [\r\n\t\"debug\" => false, // production default\r\n];",
        ];
    }

    #[Group('expected')]
    #[DataProvider('provideExpectedArrays')]
    public function testCodeWithArrays(array $value, string $expected): void {
        $generated = ToCode::code($value);

        $this->assertSame($expected, $generated);
        $this->assertRoundTrips($value, $generated);
    }

    /**
     * @return iterable<non-empty-string, array{array<int|string, mixed>, string}>
     */
    public static function provideExpectedArrays(): iterable {
        yield 'empty array' => [[], '[]'];
        yield 'simple list omits numeric keys' => [
            ['apple', 'banana', 'cherry'],
            "[\r\n\t\"apple\",\r\n\t\"banana\",\r\n\t\"cherry\",\r\n]",
        ];
        yield 'associative array' => [
            ['host' => '127.0.0.1', 'port' => 3306],
            "[\r\n\t\"host\" => \"127.0.0.1\",\r\n\t\"port\" => 3306,\r\n]",
        ];
        yield 'nested associative and list with empty sub-array' => [
            [
                'meta' => ['version' => 2],
                'tags' => ['php', 'codegen'],
                'empty' => [],
            ],
            "[\r\n"
            . "\t\"meta\" => [\r\n"
            . "\t\t\"version\" => 2,\r\n"
            . "\t],\r\n"
            . "\t\"tags\" => [\r\n"
            . "\t\t\"php\",\r\n"
            . "\t\t\"codegen\",\r\n"
            . "\t],\r\n"
            . "\t\"empty\" => [],\r\n"
            . ']',
        ];
        yield 'non-sequential numeric keys keep explicit keys' => [
            [1 => 'first', 5 => 'fifth'],
            "[\r\n\t1 => \"first\",\r\n\t5 => \"fifth\",\r\n]",
        ];
        yield 'array containing multiline Nowdoc value' => [
            ['note' => "line 1\nline 2", 'ok' => true],
            "[\r\n\t\"note\" => <<<'STR'\r\nline 1\nline 2\r\nSTR,\r\n\t\"ok\" => true,\r\n]",
        ];
    }

    #[Group('expected')]
    #[DataProvider('provideExpectedComments')]
    public function testCodeWithComments(
        mixed $value,
        string $variable,
        array $comments,
        string $expected,
    ): void {
        $generated = ToCode::code($value, variable: $variable, comments: $comments);

        $this->assertSame($expected, $generated);
    }

    /**
     * @return iterable<non-empty-string, array{mixed, string, array<int|string, mixed>, string}>
     */
    public static function provideExpectedComments(): iterable {
        yield 'scalar variable matched by bare name' => [
            60,
            'ttl',
            ['ttl' => 'cache lifetime'],
            '$ttl = 60; // cache lifetime',
        ];
        yield 'scalar variable matched by $name key' => [
            60,
            '$ttl',
            ['$ttl' => 'explicit dollar key'],
            '$ttl = 60; // explicit dollar key',
        ];
        yield 'scalar variable with leading $ matched by bare key' => [
            60,
            '$ttl',
            ['ttl' => 'bare key fallback'],
            '$ttl = 60; // bare key fallback',
        ];
        yield 'callable with comment' => [
            10,
            'setLimit()',
            ['setLimit()' => 'max items'],
            'setLimit(10); // max items',
        ];
        yield 'scoped nested comments do not leak parent comments into child' => [
            ['id' => 1, 'child' => ['id' => 2, 'empty' => []]],
            '',
            [
                'id' => 'root id',
                'child' => [
                    '__self' => 'child section',
                    'id' => 'child id',
                    'empty' => 'empty sub-array',
                ],
            ],
            "[\r\n"
            . "\t\"id\" => 1, // root id\r\n"
            . "\t\"child\" => [ // child section\r\n"
            . "\t\t\"id\" => 2, // child id\r\n"
            . "\t\t\"empty\" => [], // empty sub-array\r\n"
            . "\t],\r\n"
            . ']',
        ];
        yield 'list comments attach by numeric index' => [
            ['primary', 'secondary'],
            '',
            [0 => 'default option'],
            "[\r\n\t\"primary\", // default option\r\n\t\"secondary\",\r\n]",
        ];
    }

    #[Group('expected')]
    #[DataProvider('provideExpectedDateTimesAndZones')]
    public function testCodeWithDateTimeAndDateTimeZone(
        DateTimeInterface|DateTimeZone $value,
        string $expected,
    ): void {
        $generated = ToCode::code($value);

        $this->assertSame($expected, $generated);
        $this->assertRoundTrips($value, $generated);
    }

    /**
     * @return iterable<non-empty-string, array{DateTimeInterface|DateTimeZone, string}>
     */
    public static function provideExpectedDateTimesAndZones(): iterable {
        yield 'DateTime with numeric offset' => [
            new DateTime('2026-12-21T08:30:00+00:00'),
            'new \DateTime("2026-12-21T08:30:00+00:00")',
        ];
        yield 'DateTimeImmutable with negative offset' => [
            new DateTimeImmutable('2026-12-21T08:30:00-06:00'),
            'new \DateTimeImmutable("2026-12-21T08:30:00-06:00")',
        ];
        yield 'DateTimeImmutable with offset and microseconds' => [
            new DateTimeImmutable('2026-12-21T08:30:00.123456+00:00'),
            'new \DateTimeImmutable("2026-12-21T08:30:00.123456+00:00")',
        ];
        yield 'DateTimeImmutable preserves named IANA timezone' => [
            new DateTimeImmutable('2026-12-21T08:30:00', new DateTimeZone('America/Mexico_City')),
            'new \DateTimeImmutable("2026-12-21T08:30:00", new \DateTimeZone("America/Mexico_City"))',
        ];
        yield 'DateTime preserves named timezone and microseconds' => [
            new DateTime('2026-12-21T08:30:00.654321', new DateTimeZone('Europe/Madrid')),
            'new \DateTime("2026-12-21T08:30:00.654321", new \DateTimeZone("Europe/Madrid"))',
        ];
        yield 'DateTimeImmutable with UTC named timezone' => [
            new DateTimeImmutable('2026-12-21T08:30:00', new DateTimeZone('UTC')),
            'new \DateTimeImmutable("2026-12-21T08:30:00", new \DateTimeZone("UTC"))',
        ];
        yield 'standalone DateTimeZone named' => [
            new DateTimeZone('America/Mexico_City'),
            'new \DateTimeZone("America/Mexico_City")',
        ];
        yield 'standalone DateTimeZone offset' => [
            new DateTimeZone('+05:30'),
            'new \DateTimeZone("+05:30")',
        ];
    }

    #[Group('expected')]
    #[DataProvider('provideExpectedDateIntervals')]
    public function testCodeWithDateInterval(DateInterval $interval, ?string $expected): void {
        $generated = ToCode::code($interval);

        if ($expected !== null) {
            $this->assertSame($expected, $generated);
        } else {
            $this->assertStringStartsWith('unserialize(', $generated);
        }
        $this->assertRoundTrips($interval, $generated);
    }

    /**
     * @return iterable<non-empty-string, array{DateInterval, ?string}>
     */
    public static function provideExpectedDateIntervals(): iterable {
        yield 'full date and time spec' => [
            new DateInterval('P2Y3M4DT5H6M7S'),
            'new \DateInterval("P2Y3M4DT5H6M7S")',
        ];
        yield 'date-only spec omits T' => [
            new DateInterval('P1Y6M15D'),
            'new \DateInterval("P1Y6M15D")',
        ];
        yield 'time-only spec includes PT' => [
            new DateInterval('PT1H30M5S'),
            'new \DateInterval("PT1H30M5S")',
        ];
        yield 'zero interval' => [
            new DateInterval('PT0S'),
            'new \DateInterval("PT0S")',
        ];
        yield 'inverted interval falls back to unserialize' => [
            (new DateTimeImmutable('2026-01-10'))->diff(new DateTimeImmutable('2026-01-01')),
            null,
        ];
        yield 'microsecond interval falls back to unserialize' => [
            (new DateTimeImmutable('2026-01-01T00:00:00.000000+00:00'))
                ->diff(new DateTimeImmutable('2026-01-01T00:00:01.250000+00:00')),
            null,
        ];
    }

    #[Group('expected')]
    #[DataProvider('provideExpectedDatePeriods')]
    public function testCodeWithDatePeriod(DatePeriod $period, string $expected): void {
        $generated = ToCode::code($period);

        $this->assertSame($expected, $generated);
        $this->assertRoundTrips($period, $generated);
    }

    /**
     * @return iterable<non-empty-string, array{DatePeriod, string}>
     */
    public static function provideExpectedDatePeriods(): iterable {
        $start = new DateTimeImmutable('2026-01-01T00:00:00+00:00');
        $end = new DateTimeImmutable('2026-01-09T00:00:00+00:00');
        $iv = new DateInterval('P2D');

        yield 'start, interval, end' => [
            new DatePeriod($start, $iv, $end),
            "new \\DatePeriod(\r\n"
            . "\tnew \\DateTimeImmutable(\"2026-01-01T00:00:00+00:00\"),\r\n"
            . "\tnew \\DateInterval(\"P2D\"),\r\n"
            . "\tnew \\DateTimeImmutable(\"2026-01-09T00:00:00+00:00\")\r\n"
            . ')',
        ];
        yield 'start, interval, end with EXCLUDE_START_DATE' => [
            new DatePeriod($start, $iv, $end, DatePeriod::EXCLUDE_START_DATE),
            "new \\DatePeriod(\r\n"
            . "\tnew \\DateTimeImmutable(\"2026-01-01T00:00:00+00:00\"),\r\n"
            . "\tnew \\DateInterval(\"P2D\"),\r\n"
            . "\tnew \\DateTimeImmutable(\"2026-01-09T00:00:00+00:00\"),\r\n"
            . "\t\\DatePeriod::EXCLUDE_START_DATE\r\n"
            . ')',
        ];
        yield 'start, interval, end with INCLUDE_END_DATE' => [
            new DatePeriod($start, $iv, $end, DatePeriod::INCLUDE_END_DATE),
            "new \\DatePeriod(\r\n"
            . "\tnew \\DateTimeImmutable(\"2026-01-01T00:00:00+00:00\"),\r\n"
            . "\tnew \\DateInterval(\"P2D\"),\r\n"
            . "\tnew \\DateTimeImmutable(\"2026-01-09T00:00:00+00:00\"),\r\n"
            . "\t\\DatePeriod::INCLUDE_END_DATE\r\n"
            . ')',
        ];
        yield 'start, interval, end with both flags' => [
            new DatePeriod($start, $iv, $end, DatePeriod::EXCLUDE_START_DATE | DatePeriod::INCLUDE_END_DATE),
            "new \\DatePeriod(\r\n"
            . "\tnew \\DateTimeImmutable(\"2026-01-01T00:00:00+00:00\"),\r\n"
            . "\tnew \\DateInterval(\"P2D\"),\r\n"
            . "\tnew \\DateTimeImmutable(\"2026-01-09T00:00:00+00:00\"),\r\n"
            . "\t\\DatePeriod::EXCLUDE_START_DATE | \\DatePeriod::INCLUDE_END_DATE\r\n"
            . ')',
        ];
        yield 'start, interval, recurrences' => [
            new DatePeriod($start, $iv, 3),
            "new \\DatePeriod(\r\n"
            . "\tnew \\DateTimeImmutable(\"2026-01-01T00:00:00+00:00\"),\r\n"
            . "\tnew \\DateInterval(\"P2D\"),\r\n"
            . "\t3\r\n"
            . ')',
        ];
        yield 'start, interval, recurrences with EXCLUDE_START_DATE' => [
            new DatePeriod($start, $iv, 3, DatePeriod::EXCLUDE_START_DATE),
            "new \\DatePeriod(\r\n"
            . "\tnew \\DateTimeImmutable(\"2026-01-01T00:00:00+00:00\"),\r\n"
            . "\tnew \\DateInterval(\"P2D\"),\r\n"
            . "\t3,\r\n"
            . "\t\\DatePeriod::EXCLUDE_START_DATE\r\n"
            . ')',
        ];
        yield 'ISO-8601 DatePeriod preserves DateTimeImmutable' => [
            DatePeriod::createFromISO8601String('R4/2026-01-01T00:00:00Z/P7D'),
            "new \\DatePeriod(\r\n"
            . "\tnew \\DateTimeImmutable(\"2026-01-01T00:00:00+00:00\"),\r\n"
            . "\tnew \\DateInterval(\"P7D\"),\r\n"
            . "\t4\r\n"
            . ')',
        ];
    }

    #[Group('expected')]
    public function testDatePeriodNestedInsideArrayAlignsIndentation(): void {
        $period = new DatePeriod(
            new DateTimeImmutable('2026-01-01T00:00:00+00:00'),
            new DateInterval('P1D'),
            2
        );
        $generated = ToCode::code(['window' => $period]);

        $expected = "[\r\n"
            . "\t\"window\" => new \\DatePeriod(\r\n"
            . "\t\tnew \\DateTimeImmutable(\"2026-01-01T00:00:00+00:00\"),\r\n"
            . "\t\tnew \\DateInterval(\"P1D\"),\r\n"
            . "\t\t2\r\n"
            . "\t),\r\n"
            . ']';

        $this->assertSame($expected, $generated);
        $evaluated = eval("return {$generated};");
        $this->assertSame(self::periodDates($period), self::periodDates($evaluated['window']));
    }

    #[Group('expected')]
    #[DataProvider('provideExpectedEnums')]
    public function testCodeWithEnums(UnitEnum $enum, string $expected): void {
        $generated = ToCode::code($enum);

        $this->assertSame($expected, $generated);
        $this->assertSame($enum, eval("return {$generated};"));
    }

    /**
     * @return iterable<non-empty-string, array{UnitEnum, string}>
     */
    public static function provideExpectedEnums(): iterable {
        yield 'unit enum' => [ToCodeTestUnitEnum::Alpha, '\ToCodeTestUnitEnum::Alpha'];
        yield 'string-backed enum' => [ToCodeTestStringEnum::Active, '\ToCodeTestStringEnum::Active'];
        yield 'int-backed enum' => [ToCodeTestIntEnum::High, '\ToCodeTestIntEnum::High'];
    }

    #[Group('expected')]
    #[DataProvider('provideExpectedCoreObjects')]
    public function testCodeWithStdClassSplFixedArrayAndArrayObject(object $value, string $expected): void {
        $generated = ToCode::code($value);

        $this->assertSame($expected, $generated);
        $this->assertRoundTrips($value, $generated);
    }

    /**
     * @return iterable<non-empty-string, array{object, string}>
     */
    public static function provideExpectedCoreObjects(): iterable {
        yield 'empty stdClass' => [
            new stdClass(),
            '(object) []',
        ];
        yield 'populated stdClass' => [
            (object) ['id' => 10, 'name' => 'demo'],
            "(object) [\r\n\t\"id\" => 10,\r\n\t\"name\" => \"demo\",\r\n]",
        ];

        $emptyFixed = new SplFixedArray(0);
        yield 'empty SplFixedArray' => [
            $emptyFixed,
            '\SplFixedArray::fromArray([])',
        ];

        $fixed = new SplFixedArray(3);
        $fixed[0] = 'first';
        $fixed[2] = 'third';
        yield 'SplFixedArray with null gap' => [
            $fixed,
            "\\SplFixedArray::fromArray([\r\n\t\"first\",\r\n\tnull,\r\n\t\"third\",\r\n])",
        ];

        yield 'empty ArrayObject' => [
            new ArrayObject(),
            'new \ArrayObject([])',
        ];
        yield 'populated ArrayObject default flags' => [
            new ArrayObject(['a' => 1, 'b' => 2]),
            "new \\ArrayObject([\r\n\t\"a\" => 1,\r\n\t\"b\" => 2,\r\n])",
        ];
        yield 'ArrayObject with STD_PROP_LIST' => [
            new ArrayObject(['x' => 1], ArrayObject::STD_PROP_LIST),
            "new \\ArrayObject([\r\n\t\"x\" => 1,\r\n], \\ArrayObject::STD_PROP_LIST)",
        ];
        yield 'ArrayObject with ARRAY_AS_PROPS' => [
            new ArrayObject(['x' => 1], ArrayObject::ARRAY_AS_PROPS),
            "new \\ArrayObject([\r\n\t\"x\" => 1,\r\n], \\ArrayObject::ARRAY_AS_PROPS)",
        ];
        yield 'ArrayObject with combined flags' => [
            new ArrayObject(['x' => 1], ArrayObject::STD_PROP_LIST | ArrayObject::ARRAY_AS_PROPS),
            "new \\ArrayObject([\r\n\t\"x\" => 1,\r\n], \\ArrayObject::STD_PROP_LIST | \\ArrayObject::ARRAY_AS_PROPS)",
        ];
        yield 'ArrayObject with custom iterator class and default flags' => [
            new ArrayObject(['x' => 1], 0, ToCodeTestCustomIterator::class),
            "new \\ArrayObject([\r\n\t\"x\" => 1,\r\n], 0, \\ToCodeTestCustomIterator::class)",
        ];
        yield 'ArrayObject with custom iterator class and flags' => [
            new ArrayObject(['x' => 1], ArrayObject::ARRAY_AS_PROPS, ToCodeTestCustomIterator::class),
            "new \\ArrayObject([\r\n\t\"x\" => 1,\r\n], \\ArrayObject::ARRAY_AS_PROPS, \\ToCodeTestCustomIterator::class)",
        ];
        yield 'ArrayObject with custom non-standard flag bit only' => [
            new ArrayObject(['x' => 1], 4),
            "new \\ArrayObject([\r\n\t\"x\" => 1,\r\n], 4)",
        ];
        yield 'ArrayObject with ARRAY_AS_PROPS combined with custom flag bit' => [
            new ArrayObject(['x' => 1], ArrayObject::ARRAY_AS_PROPS | 4),
            "new \\ArrayObject([\r\n\t\"x\" => 1,\r\n], \\ArrayObject::ARRAY_AS_PROPS | 4)",
        ];
        yield 'ArrayObject with both standard flags combined with custom flag bit' => [
            new ArrayObject(['x' => 1], ArrayObject::STD_PROP_LIST | ArrayObject::ARRAY_AS_PROPS | 8),
            "new \\ArrayObject([\r\n\t\"x\" => 1,\r\n], \\ArrayObject::STD_PROP_LIST | \\ArrayObject::ARRAY_AS_PROPS | 8)",
        ];
    }

    #[Group('expected')]
    #[RequiresPhpExtension('bcmath')]
    #[DataProvider('provideExpectedBcMathNumbers')]
    public function testCodeWithBcMathNumber(int|string $raw, string $expectedCode, int $expectedScale): void {
        $number = new \BcMath\Number($raw);
        $generated = ToCode::code($number);

        $this->assertSame($expectedCode, $generated);

        /** @var \BcMath\Number $evaluated */
        $evaluated = eval("return {$generated};");
        $this->assertInstanceOf(\BcMath\Number::class, $evaluated);
        $this->assertSame($number->value, $evaluated->value);
        $this->assertSame($expectedScale, $evaluated->scale);
    }

    /**
     * @return iterable<non-empty-string, array{int|string, string, int}>
     */
    public static function provideExpectedBcMathNumbers(): iterable {
        yield 'integer zero' => [0, 'new \BcMath\Number("0")', 0];
        yield 'positive int' => [42, 'new \BcMath\Number("42")', 0];
        yield 'decimal preserving trailing zeros and scale' => ['123.4500', 'new \BcMath\Number("123.4500")', 4];
        yield 'negative small decimal' => ['-0.005', 'new \BcMath\Number("-0.005")', 3];
        yield 'zero with explicit scale' => ['0.00', 'new \BcMath\Number("0.00")', 2];
        yield 'high-precision 40-digit number' => [
            '123456789012345678901234567890.1234567890',
            'new \BcMath\Number("123456789012345678901234567890.1234567890")',
            10,
        ];
    }

    #[Group('expected')]
    #[RequiresPhpExtension('gmp')]
    #[DataProvider('provideExpectedGmpNumbers')]
    public function testCodeWithGmp(int|string $raw, string $expectedCode): void {
        $number = \gmp_init($raw);
        $generated = ToCode::code($number);

        $this->assertSame($expectedCode, $generated);

        /** @var \GMP $evaluated */
        $evaluated = eval("return {$generated};");
        $this->assertInstanceOf(\GMP::class, $evaluated);
        $this->assertSame(\gmp_strval($number), \gmp_strval($evaluated));
    }

    /**
     * @return iterable<non-empty-string, array{int|string, string}>
     */
    public static function provideExpectedGmpNumbers(): iterable {
        yield 'zero' => [0, '\gmp_init("0")'];
        yield 'negative int' => [-999, '\gmp_init("-999")'];
        yield 'arbitrary-precision positive integer' => [
            '1234567890123456789012345678901234567890',
            '\gmp_init("1234567890123456789012345678901234567890")',
        ];
        yield 'arbitrary-precision negative integer' => [
            '-987654321098765432109876543210',
            '\gmp_init("-987654321098765432109876543210")',
        ];
    }

    #[Group('expected')]
    #[DataProvider('provideExpectedShowCases')]
    public function testShowHtmlOutput(
        mixed $value,
        string $label,
        bool $printR,
        string $variable,
        bool $return,
        array $comments,
        array $expectedSubstrings,
        array $forbiddenSubstrings,
    ): void {
        $html = ToCode::show($value, $label, $printR, $variable, $return, $comments);

        $this->assertStringStartsWith('<fieldset ', $html);
        $this->assertStringEndsWith('</fieldset>', $html);
        foreach ($expectedSubstrings as $expected) {
            $this->assertStringContainsString($expected, $html);
        }
        foreach ($forbiddenSubstrings as $forbidden) {
            $this->assertStringNotContainsString($forbidden, $html);
        }
    }

    /**
     * @return iterable<non-empty-string, array{mixed, string, bool, string, bool, array<int|string, mixed>, list<string>, list<string>}>
     */
    public static function provideExpectedShowCases(): iterable {
        yield 'default out variable without label' => [
            42,
            '',
            false,
            'out',
            false,
            [],
            ['tab-size:4', '$out = 42;'],
            ['<legend'],
        ];
        yield 'with legend label and return flag' => [
            ['a' => 1],
            'Config',
            false,
            'cfg',
            true,
            ['a' => 'first'],
            ['<legend ', '>Config</legend>', 'return $cfg = [', '// first'],
            [],
        ];
        yield 'with print_r mode' => [
            ['k' => 'v'],
            'Raw Dump',
            true,
            'out',
            false,
            [],
            ['>Raw Dump</legend>', 'Array', '[k] =&gt; v'],
            ['$out ='],
        ];
    }

    #[Group('expected')]
    #[DataProvider('provideCustomFormattingConfigs')]
    public function testCustomNlAndTabPropertiesAreRespected(
        string $nl,
        string $tab,
        int $expectedCssTabSize,
        string $expectedCode,
    ): void {
        ToCode::$nl = $nl;
        ToCode::$tab = $tab;

        $value = ['items' => [1, 2]];
        $this->assertSame($expectedCode, ToCode::code($value));
        $this->assertStringContainsString("tab-size:{$expectedCssTabSize}", ToCode::show($value));
    }

    /**
     * @return iterable<non-empty-string, array{string, string, int, string}>
     */
    public static function provideCustomFormattingConfigs(): iterable {
        yield 'LF with 2 spaces' => [
            "\n",
            '  ',
            2,
            "[\n  \"items\" => [\n    1,\n    2,\n  ],\n]",
        ];
        yield 'LF with 4 spaces' => [
            "\n",
            '    ',
            4,
            "[\n    \"items\" => [\n        1,\n        2,\n    ],\n]",
        ];
        yield 'CRLF with literal tab' => [
            "\r\n",
            "\t",
            4,
            "[\r\n\t\"items\" => [\r\n\t\t1,\r\n\t\t2,\r\n\t],\r\n]",
        ];
    }

    #[Group('expected')]
    public function testSubclassOverridesAreHonoredViaLateStaticBinding(): void {
        // Subclass lowers SHORT_STRING_LIMIT to 5
        $this->assertSame("<<<'STR'\r\n123456\r\nSTR", ToCodeTestCustomSubclass::code('123456'));
        $this->assertSame('"12345"', ToCodeTestCustomSubclass::code('12345'));

        // Subclass overrides dateTimeToCode(), which must also apply inside DatePeriod and wrappers
        $dt = new DateTimeImmutable('2026-06-15T12:00:00+00:00');
        $this->assertSame('CUSTOM_DT(2026-06-15)', ToCodeTestCustomSubclass::code($dt));
        $this->assertSame('$d = CUSTOM_DT(2026-06-15);', ToCodeTestCustomSubclass::variable('d', $dt));
        $this->assertSame('return CUSTOM_DT(2026-06-15);', ToCodeTestCustomSubclass::return($dt));

        $period = new DatePeriod($dt, new DateInterval('P1D'), 2);
        $this->assertStringContainsString('CUSTOM_DT(2026-06-15)', ToCodeTestCustomSubclass::code($period));
    }

    // =========================================================================
    // 2. EDGE CASES
    // =========================================================================

    #[Group('edge-cases')]
    #[DataProvider('provideStringLengthBoundaries')]
    public function testStringLengthBoundaryConditions(string $value, bool $expectNowdoc): void {
        $generated = ToCode::code($value);

        if ($expectNowdoc) {
            $this->assertStringStartsWith("<<<'STR'", $generated);
        } else {
            $this->assertStringStartsWith('"', $generated);
            $this->assertStringEndsWith('"', $generated);
        }
        $this->assertRoundTrips($value, $generated);
    }

    /**
     * @return iterable<non-empty-string, array{string, bool}>
     */
    public static function provideStringLengthBoundaries(): iterable {
        yield 'exact ASCII limit (80 chars) stays short' => [str_repeat('x', ToCode::SHORT_STRING_LIMIT), false];
        yield 'ASCII limit + 1 (81 chars) switches to Nowdoc' => [str_repeat('x', ToCode::SHORT_STRING_LIMIT + 1), true];
        yield 'exact multibyte UTF-8 limit (80 chars, 160 bytes) stays short' => [str_repeat('á', ToCode::SHORT_STRING_LIMIT), false];
        yield 'multibyte UTF-8 limit + 1 (81 chars) switches to Nowdoc' => [str_repeat('á', ToCode::SHORT_STRING_LIMIT + 1), true];
    }

    #[Group('edge-cases')]
    #[DataProvider('provideQuoteCountBoundaries')]
    public function testQuoteCountBoundaries(string $value, string $expectedDelimiter): void {
        $generated = ToCode::code($value);

        $this->assertStringStartsWith($expectedDelimiter, $generated);
        $this->assertRoundTrips($value, $generated);
    }

    /**
     * @return iterable<non-empty-string, array{string, string}>
     */
    public static function provideQuoteCountBoundaries(): iterable {
        yield '0 double, 5 single -> double quotes (1.1)' => ["'''''", '"'];
        yield '5 double, 0 single -> single quotes (1.2)' => ['"""""', "'"];
        yield '2 double, 2 single -> double quotes wins (1.3)' => ['""\'\'', '"'];
        yield '2 double, 3 single -> double quotes (1.3)' => ['""\'\'\'', '"'];
        yield '3 double, 2 single -> single quotes (1.4)' => ['"""\'\'', "'"];
        yield '3 double, 3 single -> Nowdoc (1.5)' => ['"""\'\'\'', "<<<'STR'"];
    }

    #[Group('edge-cases')]
    #[DataProvider('provideTrickyStrings')]
    public function testTrickyStringEscapingAndNowdocCollisions(string $value, string $nl, ?string $expectedPrefix = null): void {
        ToCode::$nl = $nl;
        $generated = ToCode::code($value);

        if ($expectedPrefix !== null) {
            $this->assertStringStartsWith($expectedPrefix, $generated);
        }
        $this->assertRoundTrips($value, $generated);
    }

    /**
     * @return iterable<non-empty-string, array{0: string, 1: string, 2?: ?string}>
     */
    public static function provideTrickyStrings(): iterable {
        yield 'trailing backslash in double-quoted string' => ['C:\\', "\r\n", '"'];
        yield 'trailing backslash in single-quoted string' => ['say "hi" \\', "\r\n", "'"];
        yield 'consecutive backslashes with quotes' => ['\\"\\\\\'', "\r\n", '"'];
        yield 'PHP variable interpolation patterns in double quotes' => ['$foo {$bar} ${baz} $this->x', "\r\n", '"'];
        yield 'Nowdoc collision with STR picks STR_1' => ["line1\nSTR\nline2", "\r\n", "<<<'STR_1'"];
        yield 'Nowdoc collision with STR and STR_1 picks STR_2' => ["STR\nSTR_1\nend", "\r\n", "<<<'STR_2'"];
        yield 'multiline string with trailing newline' => ["line1\nline2\n", "\r\n", "<<<'STR'"];
        yield 'single newline only' => ["\n", "\r\n", "<<<'STR'"];
        yield 'standalone CR under CRLF' => ["before\rafter", "\r\n", "<<<'STR'"];
        yield 'trailing CR under LF bypasses Nowdoc to stay lossless' => ["hello\r", "\n", '"'];
        yield 'null byte forces escaped double quotes' => ["a\0b", "\r\n", '"'];
        yield 'control characters v, e, f, 0x01, 0x7F' => ["\v\e\f\x01\x1F\x7F", "\r\n", '"'];
        yield 'short string with literal tab' => ["col1\tcol2", "\r\n", '"'];
    }

    #[Group('edge-cases')]
    #[DataProvider('provideTrickyArrays')]
    public function testTrickyArrayKeysAndStructures(array $value): void {
        $generated = ToCode::code($value);

        $this->assertStringNotContainsString("<<<'", $generated, 'Array keys must never use Nowdoc syntax');
        $this->assertRoundTrips($value, $generated);
    }

    /**
     * @return iterable<non-empty-string, array{array<int|string, mixed>}>
     */
    public static function provideTrickyArrays(): iterable {
        yield 'long key with more double quotes than single quotes uses single-quote fallback' => [
            [str_repeat('"', 50) . str_repeat('a', 40) . "'" => 1],
        ];
        yield 'long key with more single quotes than double quotes uses double-quote fallback' => [
            [str_repeat("'", 50) . str_repeat('a', 40) . '"' => 1],
        ];
        yield 'multiline array key is escaped on single line' => [
            ["line1\nline2" => 'val'],
        ];
        yield 'quote-heavy array key (>= 3 of both) avoids Nowdoc' => [
            ['"""\'\'\'' => 'val'],
        ];
        yield 'JSON-like string as array key is not wrapped in json_encode()' => [
            ['{"a":1,"b":2}' => 'val'],
        ];
        yield 'negative and sparse integer keys are not treated as list' => [
            [-2 => 'neg', 0 => 'zero', 3 => 'three'],
        ];
        yield 'numeric-looking string keys stay strings' => [
            ['01' => 'leading-zero', '' => 'empty-key'],
        ];
        yield 'nested stdClass inside array aligns cleanly' => [
            ['nested' => (object) ['x' => 1, 'y' => (object) []]],
        ];
    }

    #[Group('edge-cases')]
    #[DataProvider('provideSpecialNumbers')]
    public function testSpecialFloatsAndExtremeInts(int|float $value, string $expected, bool $checkRoundTrip): void {
        $generated = ToCode::code($value);

        $this->assertSame($expected, $generated);
        if ($checkRoundTrip) {
            $this->assertRoundTrips($value, $generated);
        } else {
            $this->assertTrue(is_nan(eval("return {$generated};")));
        }
    }

    /**
     * @return iterable<non-empty-string, array{int|float, string, bool}>
     */
    public static function provideSpecialNumbers(): iterable {
        yield 'positive infinity' => [INF, 'INF', true];
        yield 'negative infinity' => [-INF, '-INF', true];
        yield 'NAN' => [NAN, 'NAN', false];
        yield 'very small float keeps precision' => [1.0e-15, '1.0E-15', true];
        yield 'PHP_INT_MAX' => [PHP_INT_MAX, (string) PHP_INT_MAX, true];
        yield 'PHP_INT_MIN + 1' => [PHP_INT_MIN + 1, (string) (PHP_INT_MIN + 1), true];
    }

    #[Group('edge-cases')]
    #[DataProvider('provideJsonEdgeCases')]
    public function testJsonEdgeCases(string $value, bool $expectPrettyJson, ?string $expectedSubstring = null): void {
        $generated = ToCode::code($value);

        if ($expectPrettyJson) {
            $this->assertStringStartsWith('json_encode(json_decode(', $generated);
        } else {
            $this->assertStringNotContainsString('json_encode(json_decode(', $generated);
        }
        if ($expectedSubstring !== null) {
            $this->assertStringContainsString($expectedSubstring, $generated);
        }
        $this->assertRoundTrips($value, $generated);
    }

    /**
     * @return iterable<non-empty-string, array{0: string, 1: bool, 2?: ?string}>
     */
    public static function provideJsonEdgeCases(): iterable {
        yield 'empty JSON object stays short string' => ['{}', false, '"{}"'];
        yield 'empty JSON array stays short string' => ['[]', false, '"[]"'];
        yield 'JSON containing literal JSON avoids Nowdoc tag collision' => ['{"format":"JSON"}', true, "<<<'JSON_1'"];
        yield 'JSON containing JSON and JSON_1 picks JSON_2' => ['{"a":"JSON","b":"JSON_1"}', true, "<<<'JSON_2'"];
        yield 'JSON preserves CRLF/LF setting' => ['{"a":1}', true, "<<<'JSON'"];
    }

    #[Group('edge-cases')]
    public function testDateTimeWithZuluTimezoneAndDaysOnlyDateInterval(): void {
        $zulu = new DateTimeImmutable('2026-01-01T00:00:00Z');
        $zuluCode = ToCode::code($zulu);
        $this->assertSame('new \DateTimeImmutable("2026-01-01T00:00:00", new \DateTimeZone("Z"))', $zuluCode);
        $this->assertRoundTrips($zulu, $zuluCode);

        $daysOnly = DateInterval::__set_state([
            'y' => 0,
            'm' => 0,
            'd' => 0,
            'h' => 0,
            'i' => 0,
            's' => 0,
            'f' => 0.0,
            'invert' => 0,
            'days' => 14,
            'from_string' => false,
        ]);
        $daysCode = ToCode::code($daysOnly);
        $this->assertSame('new \DateInterval("P14D")', $daysCode);
        /** @var DateInterval $evalDays */
        $evalDays = eval("return {$daysCode};");
        $this->assertSame(14, $evalDays->d);
    }

    #[Group('edge-cases')]
    #[DataProvider('provideShowEdgeCases')]
    public function testShowHtmlEscapingAndTabSizeEdgeCases(
        mixed $value,
        string $label,
        bool $printR,
        string $tab,
        int $expectedTabSize,
        string $expectedEscaped,
        string $forbiddenRaw,
    ): void {
        ToCode::$tab = $tab;
        $html = ToCode::show($value, $label, $printR);

        $this->assertStringContainsString("tab-size:{$expectedTabSize}", $html);
        $this->assertStringContainsString($expectedEscaped, $html);
        $this->assertStringNotContainsString($forbiddenRaw, $html);
    }

    /**
     * @return iterable<non-empty-string, array{mixed, string, bool, string, int, string, string}>
     */
    public static function provideShowEdgeCases(): iterable {
        yield 'XSS payload in value is HTML-escaped' => [
            '<script>alert("xss")</script>',
            '',
            false,
            "\t",
            4,
            '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;',
            '<script>',
        ];
        yield 'XSS payload in label is HTML-escaped' => [
            1,
            '<img src=x onerror=alert(1)>',
            false,
            "\t",
            4,
            '&lt;img src=x onerror=alert(1)&gt;',
            '<img ',
        ];
        yield 'XSS payload in print_r mode is HTML-escaped' => [
            ['html' => '<b>bold & "quoted"</b>'],
            '',
            true,
            "\t",
            4,
            '&lt;b&gt;bold &amp; &quot;quoted&quot;&lt;/b&gt;',
            '<b>bold',
        ];
        yield 'empty $tab clamps CSS tab-size to 1' => [
            ['a' => 1],
            '',
            false,
            '',
            1,
            '&quot;a&quot; =&gt; 1',
            'tab-size:0',
        ];
        yield 'double tab character still uses CSS tab-size:4' => [
            ['a' => 1],
            '',
            false,
            "\t\t",
            4,
            '&quot;a&quot; =&gt; 1',
            'tab-size:2',
        ];
    }

    #[Group('edge-cases')]
    public function testCircularArrayAndCircularStdClassHitMaxDepthSafely(): void {
        $circArray = [];
        $circArray['self'] = &$circArray;
        $arrayCode = ToCode::code($circArray);
        $this->assertStringContainsString('MAX DEPTH EXCEEDED', $arrayCode);

        $circObj = new stdClass();
        $circObj->self = $circObj;
        $objCode = ToCode::code($circObj);
        $this->assertStringContainsString('MAX DEPTH EXCEEDED', $objCode);
    }

    // =========================================================================
    // 3. INVALID / WRONG INPUTS
    // =========================================================================

    #[Group('invalid-inputs')]
    #[DataProvider('provideInvalidTypeCalls')]
    public function testInvalidArgumentTypesThrowTypeError(callable $invocation): void {
        $this->expectException(TypeError::class);

        $invocation();
    }

    /**
     * @return iterable<non-empty-string, array{callable}>
     */
    public static function provideInvalidTypeCalls(): iterable {
        yield 'code() with non-string variable' => [static fn () => ToCode::code(1, variable: 123)]; // @phpstan-ignore argument.type
        yield 'code() with non-bool return' => [static fn () => ToCode::code(1, return: 'yes')]; // @phpstan-ignore argument.type
        yield 'code() with non-array comments' => [static fn () => ToCode::code(1, comments: 'bad')]; // @phpstan-ignore argument.type
        yield 'variable() with non-string name' => [static fn () => ToCode::variable(999, 'val')]; // @phpstan-ignore argument.type
        yield 'return() with non-array comments' => [static fn () => ToCode::return(1, 'bad')]; // @phpstan-ignore argument.type
        yield 'dump() with non-string variable' => [static fn () => ToCode::dump(1, variable: [])]; // @phpstan-ignore argument.type
        yield 'show() with non-bool print_r' => [static fn () => ToCode::show(1, print_r: 'true')]; // @phpstan-ignore argument.type
        yield 'setting $nl to int' => [static function (): void { ToCode::$nl = 10; }]; // @phpstan-ignore assign.propertyType
        yield 'setting $tab to null' => [static function (): void { ToCode::$tab = null; }]; // @phpstan-ignore assign.propertyType
    }

    #[Group('invalid-inputs')]
    public function testDirectInstantiationThrowsError(): void {
        $this->expectException(Error::class);
        $this->expectExceptionMessageIsOrContains('protected');

        /** @phpstan-ignore new.internalClass */
        new ToCode();
    }

    #[Group('invalid-inputs')]
    #[DataProvider('provideUnsupportedValues')]
    public function testUnsupportedRuntimeValuesProduceValidTodoPlaceholders(
        callable $factory,
        string $expectedSubstring,
    ): void {
        $cleanup = null;
        $value = $factory($cleanup);

        try {
            $generated = ToCode::code($value);
            $this->assertStringContainsString($expectedSubstring, $generated);
            $this->assertStringContainsString('@TODO FIX', $generated);
        } finally {
            if (is_callable($cleanup)) {
                $cleanup();
            }
        }
    }

    /**
     * @return iterable<non-empty-string, array{callable, string}>
     */
    public static function provideUnsupportedValues(): iterable {
        yield 'open stream resource' => [
            static function (?callable &$cleanup): mixed {
                $res = fopen('php://memory', 'rb+');
                $cleanup = static function () use ($res): void {
                    if (is_resource($res)) {
                        fclose($res);
                    }
                };
                return $res;
            },
            'null /* @TODO FIX unsupported type: resource',
        ];
        yield 'closed stream resource' => [
            static function (?callable &$cleanup): mixed {
                $res = fopen('php://memory', 'rb+');
                assert(is_resource($res));
                fclose($res);
                return $res;
            },
            'null /* @TODO FIX unsupported type: resource (closed)',
        ];
        yield 'closure object' => [
            static fn (?callable &$cleanup): Closure => static fn (int $x): int => $x * 2,
            'new \Closure() /* @TODO FIX parameters */',
        ];
        yield 'arbitrary custom class object' => [
            static fn (?callable &$cleanup): object => new ToCodeTestDummyObject('abc'),
            'new \ToCodeTestDummyObject() /* @TODO FIX parameters */',
        ];
    }

    #[Group('invalid-inputs')]
    #[DataProvider('provideMalformedJsonStrings')]
    public function testMalformedJsonStringsFallBackToPlainStrings(string $malformed): void {
        $generated = ToCode::code($malformed);

        $this->assertStringNotContainsString('json_encode(json_decode(', $generated);
        $this->assertRoundTrips($malformed, $generated);
    }

    /**
     * @return iterable<non-empty-string, array{string}>
     */
    public static function provideMalformedJsonStrings(): iterable {
        yield 'unquoted key in braces' => ['{bad: 1}'];
        yield 'truncated JSON array' => ['[1, 2,'];
        yield 'trailing comma in object' => ['{"a": 1,}'];
        yield 'single opening brace' => ['{'];
        yield 'valid JSON with trailing garbage' => ['{"a":1} extra'];
    }

    #[Group('invalid-inputs')]
    #[DataProvider('provideMalformedComments')]
    public function testMalformedCommentsAreSafelyIgnored(
        mixed $value,
        string $variable,
        array $comments,
        string $expected,
    ): void {
        $generated = ToCode::code($value, variable: $variable, comments: $comments);

        $this->assertSame($expected, $generated);
    }

    /**
     * @return iterable<non-empty-string, array{mixed, string, array<int|string, mixed>, string}>
     */
    public static function provideMalformedComments(): iterable {
        yield 'non-string comment on scalar variable is ignored' => [
            5,
            'x',
            ['x' => 12345],
            '$x = 5;',
        ];
        yield 'array comment on scalar variable is ignored' => [
            5,
            'x',
            ['x' => ['nested']],
            '$x = 5;',
        ];
        yield 'non-string array element and __self comments are ignored' => [
            ['a' => 1, 'b' => ['c' => 2]],
            '',
            [
                'a' => new stdClass(),
                'b' => ['__self' => 999, 'c' => false],
                'nonexistent' => 'unused',
            ],
            "[\r\n\t\"a\" => 1,\r\n\t\"b\" => [\r\n\t\t\"c\" => 2,\r\n\t],\r\n]",
        ];
    }

    // =========================================================================
    // HELPERS
    // =========================================================================

    private function assertRoundTrips(mixed $original, string $expressionCode): void {
        try {
            $evaluated = eval("return {$expressionCode};");
        } catch (Throwable $e) {
            $this->fail("Generated PHP failed to evaluate: {$e->getMessage()}\nCode:\n{$expressionCode}");
        }

        if ($original instanceof DateInterval) {
            $this->assertInstanceOf(DateInterval::class, $evaluated);
            $this->assertSame(serialize($original), serialize($evaluated));
            return;
        }

        if ($original instanceof DatePeriod) {
            $this->assertInstanceOf(DatePeriod::class, $evaluated);
            $this->assertSame(self::periodDates($original), self::periodDates($evaluated));
            return;
        }

        if ($original instanceof DateTimeInterface) {
            $this->assertSame(get_class($original), get_class($evaluated));
            $this->assertSame($original->format('Y-m-d\TH:i:s.uP'), $evaluated->format('Y-m-d\TH:i:s.uP'));
            $this->assertSame($original->getTimezone()->getName(), $evaluated->getTimezone()->getName());
            return;
        }

        if ($original instanceof DateTimeZone) {
            $this->assertInstanceOf(DateTimeZone::class, $evaluated);
            $this->assertSame($original->getName(), $evaluated->getName());
            return;
        }

        if ($original instanceof SplFixedArray) {
            $this->assertInstanceOf(SplFixedArray::class, $evaluated);
            $this->assertSame($original->getSize(), $evaluated->getSize());
            $this->assertSame($original->toArray(), $evaluated->toArray());
            return;
        }

        if ($original instanceof ArrayObject) {
            $this->assertSame(get_class($original), get_class($evaluated));
            $this->assertSame($original->getFlags(), $evaluated->getFlags());
            $this->assertSame($original->getIteratorClass(), $evaluated->getIteratorClass());
            $this->assertSame($original->getArrayCopy(), $evaluated->getArrayCopy());
            return;
        }

        $this->assertEvaluatedValueMatches($original, $evaluated);
    }

    private function assertEvaluatedValueMatches(mixed $original, mixed $evaluated): void {
        if ($original instanceof stdClass) {
            $this->assertInstanceOf(stdClass::class, $evaluated);
            $this->assertEquals($original, $evaluated);
            return;
        }

        if (is_array($original)) {
            $this->assertIsArray($evaluated);
            $this->assertSame(array_keys($original), array_keys($evaluated));
            foreach ($original as $k => $v) {
                $this->assertEvaluatedValueMatches($v, $evaluated[$k]);
            }
            return;
        }

        $this->assertSame($original, $evaluated);
    }

    /**
     * @return list<string>
     */
    private static function periodDates(DatePeriod $period): array {
        $result = [];
        foreach ($period as $dt) {
            $result[] = get_class($dt) . ':' . $dt->format('Y-m-d\TH:i:s.uP');
        }
        return $result;
    }
}

// =============================================================================
// TEST FIXTURES
// =============================================================================

enum ToCodeTestUnitEnum {
    case Alpha;
    case Beta;
}

enum ToCodeTestStringEnum: string {
    case Active = 'active';
    case Disabled = 'disabled';
}

enum ToCodeTestIntEnum: int {
    case Low = 1;
    case High = 10;
}

final class ToCodeTestCustomIterator extends ArrayIterator {}

final class ToCodeTestDummyObject {
    public function __construct(public readonly string $label) {}
}

final class ToCodeTestCustomSubclass extends ToCode {
    public const SHORT_STRING_LIMIT = 5;

    protected static function dateTimeToCode(DateTimeInterface $dt): string {
        return 'CUSTOM_DT(' . $dt->format('Y-m-d') . ')';
    }
}
