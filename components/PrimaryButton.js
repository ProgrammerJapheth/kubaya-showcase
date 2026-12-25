import { StyleSheet, Text, Pressable } from 'react-native';
import { ws } from '../utils/responsive';
import React, { useMemo } from 'react';
import Colors from '../utils/Colors';
import { useThemeMode } from '../context/ThemeContext';

const PrimaryButton = ({ bgc = 'transparent', txtc, message, onprs, borderc, disabled, marginHoriz }) => {
    const { mode } = useThemeMode();
    // Ensure readable text color on solid backgrounds across themes
    const computedTextColor = useMemo(() => {
        if (bgc && bgc !== 'transparent') {
            // Force white text on solid brand/colored buttons
            return Colors.pureWhite;
        }
        // For transparent buttons, fall back to provided or theme-mapped Colors.black
        return txtc || Colors.black;
    }, [bgc, txtc, mode]);

    return (
        <Pressable
            onPress={onprs}
            style={({ pressed }) => [
                {
                    transform: [{ translateY: pressed ? 2 : 0 }],
                    borderBottomWidth: pressed ? 2 : 3,
                },
                styles.signOutButton,
                // ws() so the margin grows with the button on iPad/Mac. (The
                // `|| 20` is kept as-is: marginHoriz={0} has always fallen back
                // to 20, and callers are laid out around that.)
                { backgroundColor: bgc, borderColor: borderc, marginHorizontal: ws(marginHoriz || 20) }
            ]}
            disabled={disabled}
        >
            <Text style={[styles.signOutButtonText, { color: computedTextColor }]}>{message}</Text>
        </Pressable>
    );
}

const styles = StyleSheet.create({
    signOutButton: {
        marginTop: ws(20),
        padding: ws(10),
        borderRadius: ws(15),
        borderWidth: 2,
    },
    signOutButtonText: {
        fontSize: ws(20),
        fontFamily: "Quicksand-Bold",
        textAlign: "center",
    }
});

export default PrimaryButton;