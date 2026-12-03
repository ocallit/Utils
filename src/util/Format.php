<?php
/** @noinspection PhpUnused */


class Format {
    public static string $null = '';
    public static string $true = 'Si';
    public static string $false = 'No';
    public static string $error = '-';

    public static string $dateFormat = 'j/M/y';
    public static string $dateTimeFormat = 'j/M/y H:i';
    public static string $timeFormat = 'H:i';


    /** @var array<string, string> Exact field name => display format. */
    public static array $fieldFormats = [];

    /**
     * Format a field using the explicit format, its configured format, or format().
     *
     * Text modes: text, label, title, caps. Number masks use 0 or #,##0,
     * optional fixed decimal places, and optional double-quoted affixes.
     * Date masks use PHP directives with separators (d/M, H:i), a single
     * directive, or a common compact mask (Ymd, Hi, His, YmdHis).
     * Formats and their literals must be controlled by the developer.
     *
     * @throws InvalidArgumentException If the selected format is invalid.
     */
    public static function field(
        string $fieldName,
        mixed $value,
        ?string $format = null,
        bool $protectHtml = true
    ): string {
        $format ??= static::$fieldFormats[$fieldName] ?? null;
        if ($format === null) {
            return static::format($value, $protectHtml);
        }

        $textMode = in_array($format, ['text', 'label', 'title', 'caps'], true);
        $numberMask = !$textMode && is_string($format) && preg_match(
            '/\A(?:"([^"]*)")?(0|#,##0?)(?:\.(0+))?(?:"([^"]*)")?\z/',
            $format,
            $parts,
            PREG_UNMATCHED_AS_NULL
        ) === 1;

        // A bad developer-supplied format must throw, even for a null value.
        if (!$textMode && !$numberMask && (!is_string($format) || !static::isFieldDateFormat($format))) {
            $name = is_string($format) ? "'$format'" : get_debug_type($format);
            throw new InvalidArgumentException("Invalid format $name for field '$fieldName'.");
        }

        if ($value === null) {
            return static::$null;
        }

        try {
            if ($value instanceof Stringable) {
                $value = (string)$value;
            }

            if ($textMode) {
                if (!is_scalar($value)) {
                    return static::$error;
                }

                $text = (string)$value;
                if ($format === 'label') {
                    $text = trim(preg_replace('/[_\s-]+/u', ' ', $text) ?? $text);
                    $text = mb_strtoupper(mb_substr($text, 0, 1, 'UTF-8'), 'UTF-8')
                          . mb_substr($text, 1, null, 'UTF-8');
                }

                $text = match ($format) {
                    'title' => mb_convert_case($text, MB_CASE_TITLE, 'UTF-8'),
                    'caps'  => mb_strtoupper($text, 'UTF-8'),
                    default => $text,
                };
                return static::protectHtml($text, $protectHtml);
            }

            if ($numberMask) {
                if (!is_scalar($value)) {
                    return static::$error;
                }

                $text = (string)$value;
                if (!is_numeric($text) || stripos($text, 'e') !== false) {
                    return static::protectHtml($text, $protectHtml);
                }

                return ($parts[1] ?? '')
                    . static::number($text, strlen($parts[3] ?? ''), $parts[2] === '0' ? '' : ',')
                    . ($parts[4] ?? '');
            }

            if (is_string($value) && static::isTime($value)) {
                return static::time($value, $format);
            }

            if ($value instanceof DateTimeInterface || (is_string($value) && (
                static::isDateString($value)
                || static::isDateTimeString($value)
                || str_starts_with($value, '0000-00-00')
            ))) {
                $result = static::dateTime($value, $format);
                return $result === $value ? static::protectHtml($result, $protectHtml) : $result;
            }

            // A number is not a Unix timestamp just because the field has a date mask.
            return is_scalar($value)
                ? static::protectHtml((string)$value, $protectHtml)
                : static::$error;
        } catch (Throwable) {
            return is_scalar($value)
                ? static::protectHtml((string)$value, $protectHtml)
                : static::$error;
        }
    }

    protected static function isFieldDateFormat(string $format): bool {
        // Ignore escaped literals; only unescaped PHP directives select date formatting.
        $plain = trim(preg_replace('/\\\\[^\r\n]/', ' ', $format) ?? '');
        $tokens = 'dDjlNSwzWFmMntLoXxYyaABgGhHisuveIOPpTZcrU';

        if ($plain === '' || strpbrk($plain, $tokens) === false
            || strspn($plain, $tokens . "0123456789 /:.,+_-\t") !== strlen($plain)) {
            return false;
        }

        // Bare words such as "capss" can be made of valid PHP directives.
        // Only opt familiar compact formats into that ambiguous syntax.
        return strlen($plain) === 1
            || preg_match('/\A[A-Za-z]+\z/', $plain) !== 1
            || in_array($plain, ['Ymd', 'ymd', 'Hi', 'His', 'YmdHis'], true);
    }

    protected static array $durationUnits = [
      'year'   => 'a',
      'month'  => 'mes',
      'day'    => 'd',
      'hour'   => 'h',
      'minute' => 'min',
      'second' => 's',
    ];

    protected static array $dateTranslate = [
        'January' => 'enero', 'February'  => 'febrero', 'March'   => 'marzo', 'April'   => 'abril', 'May' => 'mayo',
        'June'    => 'junio', 'July'    => 'julio', 'August'  => 'agosto', 'September' => 'septiembre',
        'October' => 'octubre', 'November'  => 'noviembre', 'December'  => 'diciembre',

        'Jan' => 'ene', 'Feb' => 'feb', 'Mar' => 'mar', 'Apr' => 'abr', 'Jun' => 'jun', 'Jul' => 'jul',
        'Aug' => 'ago', 'Sep' => 'sep', 'Oct' => 'oct', 'Nov' => 'nov', 'Dec' => 'dic',

        'Monday'  => 'lunes', 'Tuesday' => 'martes', 'Wednesday' => 'miércoles', 'Thursday'  => 'jueves',
        'Friday'  => 'viernes', 'Saturday'  => 'sábado', 'Sunday'  => 'domingo',

        'Mon' => 'lun', 'Tue' => 'mar', 'Wed' => 'mié', 'Thu' => 'jue', 'Fri' => 'vie', 'Sat' => 'sáb', 'Sun' => 'dom',

    ];


    /**
     * Format according to deduced value
     *
     * @param mixed $value
     * @param bool $protectHtml
     *
     * HTML protection applies exclusively to untrusted input values.
     *
     * Configuration properties, translation strings, duration units,
     * formatting patterns and explicit formatting parameters are
     * trusted developer-controlled strings and may intentionally
     * contain HTML. They must not be HTML-protected.
     *
     * Developers must not populate formatting configuration or
     * formatting parameters directly from untrusted user input.
     *
     * HTML protection is intended for HTML text content only,
     * not for HTML attributes, JavaScript or CSS contexts
    */
    public static function format(mixed $value, bool $protectHtml = false): string {
        try {
            if($value instanceof Stringable)
                $value = (string)$value;

            return match(true) {
                $value === null => static::$null,
                is_bool($value) => $value ? static::$true : static::$false,
                is_numeric($value) => static::number($value),

                $value instanceof DateTimeInterface =>static::dateTime($value),

                $value instanceof DateInterval => static::duration($value),

                !is_string($value) => static::$error,

                static::isDateString($value) => static::date($value),

                static::isDateTimeString($value) => static::dateTime($value),

                static::isTime($value) => static::time($value),

                static::isDuration($value) => static::duration($value),

                default => static::protectHtml($value, $protectHtml),
            };

        } catch(Throwable) {
            return is_scalar($value) ? static::protectHtml((string)$value,$protectHtml) : static::$error;
        }
    }

    public static function bool(mixed $value, ?string $true = null, ?string $false = null) : string {
        if($value)
            return $true ?? static::$true;
        return $false ?? static::$false;
    }

   public static function number(Stringable|string|int|float|null|bool $num, int $decimals = 2, string $thousandsSeparator = ','):string {
       try {
        if($num === null)
            return static::$null;
        $num = trim((string)$num);
        if($num === '')
            return '';
        if(!is_numeric($num) || stripos($num, 'e') !== false)
            return $num;

        $num = bcround( $num, $decimals);
        $int = strstr($num, '.', true);
        if($int === false) {
            $int = $num;
            $frac = '';
        } else {
            $frac = strstr($num, '.');
        }
        return preg_replace('/\d(?=(?:\d{3})+$)/', '${0}' . $thousandsSeparator, $int) . $frac;
       } catch (Throwable) {
           return is_scalar($num) ? (string)$num : static::$error;
       }
    }

    /**
     * Format a date, datetime or Unix timestamp as a date
     *
     * @param DateTimeInterface|string|Stringable|int|float|null $date
     * @param string|null $format
     * @return string
     */
    public static function date(DateTimeInterface|string|Stringable|int|float|null $date, ?string $format = null):string {
        return static::dateTime($date, $format ?? static::$dateFormat);
    }

    /**
     * Format a date, datetime or Unix timestamp using the specified format.
     *
     * Accepts date strings, datetime strings with up to six fractional digits, DateTimeInterface objects and Unix timestamps.
     * 
     * @param DateTimeInterface|string|Stringable|int|float|null $date
     * @param string|null $format
     * @return string
     *
     * Numeric values and numeric strings represent seconds since the Unix epoch, Unix Timestamp.
     * Unix timestamps are formatted in UTC, independently of the default PHP timezone.
     * DateTimeInterface objects retain their original timezone.
     * Date strings without a timezone use the default PHP timezone.
     * PHP's native "am" and "pm" are intentionally preserved. Do not translate them to "a. m." or "p. m.".
    */
    public static function dateTime(DateTimeInterface|string|Stringable|int|float|null $date, ?string $format = null):string {
        try {
            if($date === NULL)
                return static::$null;
            if($date instanceof DateTimeInterface)
                return static::dateTranslate($date->format($format ?? static::$dateTimeFormat));
            if($date instanceof Stringable)
                $date = (string)$date;

            // Intentional zero-date policy:
            // '0000-00-00' and '0000-00-00 00:00:00' represent
            // the absence of a date, not NULL, and return an empty string.
            // All other zero-date representations, including fractional
            // seconds, are returned unchanged.
            // This behavior is deliberate and must not be normalized.
            if($date === '0000-00-00 00:00:00' || $date === '0000-00-00')
                return '';
            if(is_string($date) && str_starts_with($date, '0000-00-00'))
                return $date;
            if(is_numeric($date))
                return static::dateTranslate(DateTimeImmutable::createFromTimestamp(($date + 0))->format($format ?? static::$dateTimeFormat) );
            if(static::isDateString($date) || static::isDateTimeString($date))
                return static::dateTranslate(new DateTimeImmutable($date)->format($format ?? static::$dateTimeFormat));
            return (string)$date;
        } catch (Throwable) {
            return is_scalar($date) ? (string)$date : static::$error;
        }
    }

    /**
     * Format a time, date, datetime or Unix timestamp as a time.
     *
     * Supports fractional seconds with up to six digits.
     * Numeric values represent Unix timestamps in seconds. in UTC time
     */
    public static function time(DateTimeInterface|string|Stringable|int|float|null $time, ?string $format = null): string {
        try {
            if($time === null)
                return static::$null;

            if($time instanceof Stringable)
                $time = (string)$time;

            if(is_string($time) && static::isTime($time))
                return new DateTimeImmutable($time)->format($format ?? static::$timeFormat);

            return static::dateTime($time, $format ?? static::$timeFormat);

        } catch(Throwable) {
            return is_scalar($time) ? (string)$time : static::$error;
        }
    }
    
    /**
     * Format a duration into human-readable components.
     *
     * Accepts numeric seconds, DateInterval objects, HH:MM:SS strings
     * and ISO 8601 duration strings (e.g. P2Y3M5DT12H30M).
     *
     * Supports negative durations and up to six fractional second digits,
     * subject to the precision of the supplied numeric representation.
     * Calendar years and months are preserved.
     *
     * Returns static::$null for null, the original representation
     * for unrecognized scalar values, and static::$error when an
     * object cannot be formatted.
     *
     * Numeric seconds and colon-separated durations are decomposed
     * into days, hours, minutes and seconds.
     * DateInterval and ISO 8601 durations preserve their calendar
     * components and are not normalized.
     *
     * @param DateInterval|Stringable|string|int|float|null $duration
     * @return string
     */
    public static function duration(DateInterval|Stringable|string|int|float|null $duration): string {
        try {
            if($duration === null)
                return static::$null;

            if($duration instanceof Stringable)
                $duration = (string)$duration;

            // Convert ISO 8601 strings to DateInterval.
            if(is_string($duration) && preg_match(
                '/\A([+-]?)(P(?=\d|T\d)(?:\d+Y)?(?:\d+M)?(?:\d+W)?(?:\d+D)?(?:T(?=\d)(?:\d+H)?(?:\d+M)?(?:\d+(?:\.(\d{1,6}))?S)?)?)\z/',
                $duration,
                $matches
              ) === 1) {
                $interval = new DateInterval(preg_replace('/\.\d+S\z/', 'S', $matches[2]));

                $interval->invert = $matches[1] === '-' ? 1 : 0;
                $interval->f = isset($matches[3])
                  ? (float)('0.' . $matches[3])
                  : 0.0;

                $duration = $interval;
            }

            $years = 0;
            $months = 0;

            if($duration instanceof DateInterval) {
                $negative = (bool)$duration->invert;

                $years = $duration->y;
                $months = $duration->m;
                $days = $duration->d;
                $hours = $duration->h;
                $minutes = $duration->i;
                $seconds = $duration->s + $duration->f;

            } else {
                // Numeric seconds.
                if(is_numeric($duration)) {
                    $total = $duration + 0;

                    // Colon-separated duration.
                } elseif(preg_match(
                    '/\A([+-]?)(\d{1,9}):([0-5]\d):([0-5]\d(?:\.\d{1,6})?)\z/',
                    $duration,
                    $matches
                  ) === 1) {
                    $total = (int)$matches[2] * 3600
                      + (int)$matches[3] * 60
                      + (float)$matches[4];

                    if($matches[1] === '-')
                        $total = -$total;

                } else {
                    return (string)$duration;
                }

                if(!is_finite((float)$total)
                  || $total >= PHP_INT_MAX
                  || $total <= PHP_INT_MIN)
                    return (string)$duration;

                $negative = $total < 0;
                $total = abs($total);

                $whole = (int)$total;
                $fraction = round($total - $whole, 6);

                if($fraction >= 1) {
                    ++$whole;
                    $fraction = 0;
                }

                $days = intdiv($whole, 86400);
                $hours = intdiv($whole % 86400, 3600);
                $minutes = intdiv($whole % 3600, 60);
                $seconds = $whole % 60 + $fraction;
            }

            // Human-readable representation.
            $units = static::$durationUnits;
            $parts = [];

            if($years)
                $parts[] = $years . ' ' . $units['year'];

            if($months)
                $parts[] = $months . ' ' . $units['month'];

            if($days)
                $parts[] = $days . ' ' . $units['day'];

            if($hours)
                $parts[] = $hours . ' ' . $units['hour'];

            if($minutes)
                $parts[] = $minutes . ' ' . $units['minute'];

            if($seconds) {
                $parts[] = rtrim(
                    rtrim(sprintf('%.6F', $seconds), '0'),
                    '.'
                  ) . ' ' . $units['second'];
            }

            if(!$parts)
                return '0 ' . $units['second'];

            return ($negative ? '-' : '') . implode(' ', $parts);

        } catch(Throwable) {
            return is_scalar($duration)
              ? (string)$duration
              : static::$error;
        }
    }

    protected static function protectHtml(string $value, bool $protectHtml): string {
        return $protectHtml ? str_replace('<', '&lt;', $value) : $value;
    }

    protected static function dateTranslate(string $formattedDate) : string {
        return strtr($formattedDate, static::$dateTranslate);
    }

    protected static function isDateString(string $date): bool {
        $len = strlen($date);

        if($len < 10 || $len > 11)
            return false;

        if(preg_match('/\A([+-]?\d{4})-(\d{2})-(\d{2})\z/', $date, $matches) !== 1)
            return false;

        return checkdate(
          (int)$matches[2],
          (int)$matches[3],
          2000 + ((int)$matches[1] % 400)
        );
    }

    protected static function isDateTimeString(string $date): bool {
        $len = strlen($date);

        if($len < 19 || $len > 27)
            return false;

        if(preg_match('/\A([+-]?\d{4})-(\d{2})-(\d{2}) (?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,6})?\z/', $date, $matches) !== 1)
            return false;

        return checkdate(
          (int)$matches[2],
          (int)$matches[3],
          2000 + ((int)$matches[1] % 400)
        );
    }

    protected static function isTime(string $time): bool {
        $len = strlen($time);

        if($len < 8 || $len > 15 || $len === 9)
            return false;

        return preg_match(
            '/\A(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,6})?\z/',
            $time
          ) === 1;
    }

    protected static function isDuration(string $duration): bool {
        $len = strlen($duration);

        if($len < 3 || $len > 191)
            return false;

        if(preg_match(
            '/\A[+-]?\d{1,9}:[0-5]\d:[0-5]\d(?:\.\d{1,6})?\z/',
            $duration
          ) === 1)
            return true;

        return preg_match(
            '/\A[+-]?P(?=\d|T\d)(?:\d+Y)?(?:\d+M)?(?:\d+W)?(?:\d+D)?(?:T(?=\d)(?:\d+H)?(?:\d+M)?(?:\d+(?:\.\d{1,6})?S)?)?\z/',
            $duration
          ) === 1;
    }

}
