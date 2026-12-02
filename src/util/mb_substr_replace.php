<?php
/** @noinspection PhpUnused */
/** @noinspection PhpRedundantOptionalArgumentInspection */

/**
 * Multibyte-safe equivalent of substr_replace().
 *
 * Has the same parameter order, range semantics and return behavior as
 * substr_replace(), except that $offset and $length are measured in
 * multibyte characters instead of bytes.
 *
 * The active encoding is mb_internal_encoding().
 *
 * - Positive $offset starts from the beginning.
 * - Negative $offset starts from the end.
 * - Positive $length replaces at most that many characters.
 * - Negative $length stops that many characters before the end.
 * - null $length replaces through the end.
 * - Zero $length inserts $replace at $offset.
 * - If $string is an array, corresponding array values from $replace,
 *   $offset and $length are applied in iteration order, as with
 *   substr_replace().
 *
 * @see substr_replace()
 */
if(!function_exists('mb_substr_replace')) {
    function mb_substr_replace(
      array|string   $string,
      array|string   $replace,
      array|int      $offset,
      array|int|null $length = NULL
    ): string|array {
        /*
         * Fast path: normal scalar-string use.
         */
        if(is_string($string)) {
            if(is_array($offset)) {
                throw new TypeError(
                  'mb_substr_replace(): Argument #3 ($offset) cannot be an array when working on a single string'
                );
            }

            if(is_array($length)) {
                throw new TypeError(
                  'mb_substr_replace(): Argument #4 ($length) cannot be an array when working on a single string'
                );
            }

            if(is_array($replace)) {
                $replace = $replace
                  ? (string)$replace[array_key_first($replace)]
                  : '';
            }

            /*
             * mb_substr($string, 0, $offset) gives exactly the portion before
             * the normalized substr_replace() offset, for both positive and
             * negative offsets.
             */
            $prefix = mb_substr($string, 0, $offset);

            if($length === NULL) {
                return $prefix . $replace;
            }

            /*
             * strlen() is intentional here. $prefix came directly from $string,
             * therefore its byte length is a valid character boundary.
             */
            $prefixBytes = strlen($prefix);
            $rest = substr($string, $prefixBytes);

            if($length >= 0) {
                return $prefix
                  . $replace
                  . mb_substr($rest, $length);
            }

            /*
             * Negative length means: stop abs($length) characters before
             * the end of the original string.
             */
            $suffix = mb_substr($string, $length);

            $stopBytes = strlen($string) - strlen($suffix);

            /*
             * If the requested stopping point is at or before the starting
             * point, substr_replace() treats the effective length as zero:
             * insertion at $offset.
             */
            if($stopBytes <= $prefixBytes) {
                $suffix = $rest;
            }

            return $prefix . $replace . $suffix;
        }

        /*
         * Array mode. substr_replace() matches the auxiliary arrays by
         * iteration position, not by array key.
         */
        $replaces = is_array($replace) ? array_values($replace) : NULL;
        $offsets = is_array($offset) ? array_values($offset) : NULL;
        $lengths = is_array($length) ? array_values($length) : NULL;

        $result = [];
        $i = 0;

        foreach($string as $key => $value) {
            $s = (string)$value;

            $r = $replaces !== NULL
              ? (string)($replaces[$i] ?? '')
              : $replace;

            $o = $offsets !== NULL
              ? (int)($offsets[$i] ?? 0)
              : $offset;

            $l = $lengths !== NULL
              ? ($lengths[$i] ?? NULL)
              : $length;

            if($l !== NULL) {
                $l = (int)$l;
            }

            $prefix = mb_substr($s, 0, $o);

            if($l === NULL) {
                $result[$key] = $prefix . $r;
                ++$i;
                continue;
            }

            $prefixBytes = strlen($prefix);
            $rest = substr($s, $prefixBytes);

            if($l >= 0) {
                $result[$key] = $prefix . $r . mb_substr($rest, $l);
                ++$i;
                continue;
            }

            $suffix = mb_substr($s, $l);

            if(strlen($s) - strlen($suffix) <= $prefixBytes) {
                $suffix = $rest;
            }

            $result[$key] = $prefix . $r . $suffix;
            ++$i;
        }

        return $result;
    }
}
