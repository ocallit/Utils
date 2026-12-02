<?php
/** @noinspection PhpUnused */
/** @noinspection PhpRedundantOptionalArgumentInspection */


function array_group(array $array, callable $callback, bool $preserve_keys = true): array {
    $result = [];
    foreach($array as $key => $value)
        if($preserve_keys)
            $result[$callback($key, $value)][$key] = $value;
        else
            $result[$callback($key, $value)][$key] = $value;
    return $result;
}
