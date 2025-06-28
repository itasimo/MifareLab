import React, { useState, useEffect } from 'react';
import { DumpToJson, IDDump } from '../utils/NFCDumptoJSON';
import { convertUint8ToArray } from '../utils/convertUint8ToArray';
import DiffNFCJSON from '../utils/diffNFCJSON';
import { Block } from './Analyze';
import CryptoJS from 'crypto-js';


function Diff() { 
   
    // State to manage parsed cards data, initialized with the JSON from sessionStorage. All parsed cards data will be stored here.
    const [cardData, setCardData] = useState([JSON.parse(sessionStorage.getItem('fileJSON'))]);

    // State to manage differences between hex strings, initialized as an empty object
    const [diffJSON, setDiffJSON] = useState({});

    // State to manage UI localization strings, retrieved from sessionStorage
    const [language, setLanguage] = useState(JSON.parse(sessionStorage.getItem('language')) || null);

    /**
     * useEffect hook to load language settings from sessionStorage when component mounts.
     * This ensures the UI displays text in the user's preferred language.
     */
    useEffect(() => {
        const loadLanguage = async () => {
            const files = sessionStorage.getItem('language') ? JSON.parse(sessionStorage.getItem('language')) : null;
            setLanguage(files);
        };
        loadLanguage();
    }, []);

    // Set up file selection handler to process NFC dumps, store as JSON, and notify components
    useEffect(() => {
        window.electronAPI?.onFileSelected((options) => {
            console.log("Selected file paths:", options);
            if (options.length === 2 && options[1] === 'diff') {
                // Read selected file and process its contents
                window.electronAPI?.readFile(options[0]).then((hexContents) => {

                    const MifareCardType = IDDump(hexContents);
                    const Main_MifareCardType = JSON.parse(sessionStorage.getItem('fileJSON')).type;

                    if (MifareCardType === null) throw new Error("E1 | Invalid MIFARE Dump file");
                    if (MifareCardType[1] !== Main_MifareCardType[1]) throw new Error("E2 | MIFARE Dump card type does not match the main card type");

                    // Remove spaces from the hex string for processing
                    hexContents = hexContents.replace(/\s+/g, '');

                    // Update hex strings state with the new hex string
                    setCardData((prevHexJSONs) => [...prevHexJSONs, convertUint8ToArray(DumpToJson(hexContents, MifareCardType[0]))]);
        
                });
            }
        });
    }, []);

    // useEffect to compute differences between hex strings whenever hexStrings state changes
    useEffect(() => {
        if (cardData.length > 1) {
            console.warn("Computing differences between hex strings:", cardData);
            
            const diffs = DiffNFCJSON(cardData);
            console.log("Computed differences:", diffs);
            
            setDiffJSON(diffs);
        }
    }, [cardData]);
    
    console.log('------------------------------------------------');
    

    return (
        <div className='w-full h-full flex flex-col font-inconsolata dark:text-dark-text text-light-text'>
            { cardData[0] ? (
            <>
                {/* Header with a button to open file dialog for diff files */}
                <div className='flex flex-row w-full h-12 items-center p-3'>
                    <button 
                        className='ml-auto text-light-text dark:text-dark-text rounded-md p-1 hover:bg-light-tertiary dark:hover:bg-dark-tertiary'
                        onClick={() => window.electronAPI?.openFileDialog('diff')}
                    >
                        {/* + SVG sign */}
                        <svg
                            xmlns="http://www.w3.org/2000/svg"
                            fill="none"
                            viewBox="0 0 24 24"
                            strokeWidth={2}
                            stroke="currentColor"
                            className="square w-6 h-6"
                        >
                            <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
                        </svg>
                    </button>
                </div>
                <div className='flex flex-row w-full h-full overflow-hidden'>
                        { cardData.map((cardData, index) => {
                            return (
                                <DiffPage
                                    key={index}
                                    parsedCardData={cardData} 
                                    diffJSON={diffJSON} 
                                    diffNumber={index}
                                    removeCard={(diffNumber) => {
                                        // Remove the diff page from parsedCardData array
                                        setCardData((prevData) => prevData.filter((_, i) => i !== diffNumber));
                                    }}
                                />
                            );
                        })}
                </div>
            </>
            ) : (
                    // Display a message when no file is loaded
                    <div className='flex justify-center items-center h-full'>
                        <h1 className='text-2xl dark:text-dark-text text-light-text'>{language.NoFile}</h1>
                    </div>
                )
            }

        </div>
    )
}


function DiffPage({ parsedCardData, diffJSON, diffNumber, removeCard }) {
    
    const cardType = parsedCardData.type[0];
    
    console.log(`Rendering DiffPage for diffNumber: ${diffNumber}, type: ${cardType}`, parsedCardData, diffJSON);
    
    return (
        <div className='border-r-2 border-light-tertiary dark:border-dark-tertiary p-2 w-full h-full overflow-auto'>
            <div className='flex flex-row justify-between items-center mb-2'>
                <h2 className='text-m font-bold mb-2'>Diff {diffNumber + 1}</h2>
                <div className="flex justify-between items-center">
                    {diffNumber > 0 && (
                        <button 
                            className='text-light-text dark:text-dark-text rounded-md p-1 hover:bg-light-tertiary dark:hover:bg-dark-tertiary'
                            onClick={() => removeCard(diffNumber)}
                        >
                            <svg 
                                xmlns="http://www.w3.org/2000/svg" 
                                fill="none" 
                                viewBox="0 0 24 24" 
                                strokeWidth={2} 
                                stroke="currentColor" 
                                className="w-5 h-5"
                            >
                                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                            </svg>
                        </button>
                    )}
                </div>
            </div>

            <div className='flex flex-col gap-2'>
                {
                    cardType === 'Classic' ? <DiffPageClassic parsedCardData={parsedCardData} diffJSON={diffJSON} diffNumber={diffNumber} /> :
                    cardType === 'Ultralight' ? <DiffPageUltralight parsedCardData={parsedCardData} diffJSON={diffJSON} diffNumber={diffNumber} /> : ''
                }
            </div>
        </div>
    );
}

function DiffPageClassic({ parsedCardData, diffJSON, diffNumber: pageNumber }) {

    // State to manage UI localization strings, retrieved from sessionStorage
    const [language, setLanguage] = useState(JSON.parse(sessionStorage.getItem('language')) || null);

    /**
     * useEffect hook to load language settings from sessionStorage when component mounts.
     * This ensures the UI displays text in the user's preferred language.
     */
    useEffect(() => {
        const loadLanguage = async () => {
            const files = sessionStorage.getItem('language') ? JSON.parse(sessionStorage.getItem('language')) : null;
            setLanguage(files);
        };
        loadLanguage();
    }, []);
    
    

    /**
     * Parses card sector data into segments for diff visualization
     * Creates arrays of data segments that highlight differences between cards
     * @returns {Array} Multi-dimensional array: [sector][block][segment] containing byte arrays
     */
    function parseBlocks() {
        // Return empty array if no diff data is available
        if (!diffJSON || Object.keys(diffJSON).length === 0) return [];
        
        // Initialize result array to store all sectors' parsed blocks
        const result = [];

        // Define a constant for empty blocks (e.g., manufacturer block)
        const EMPTY_BLOCK = null;

        // Compute the number of sectors in the parsed card data
        const sectorNumber = parsedCardData.sectors.length;
        
        // Process each sector in the card data
        for (let sectorIndex = 0; sectorIndex < sectorNumber; sectorIndex++) {
            // Array to store parsed blocks for current sector
            const sectorBlocks = [];

            // If the sector is the manufacturer block, parse it separately
            if (sectorIndex == 0) {
                const filteredUid = parsedCardData.manifacturer.uid.filter(byte => !parsedCardData.manifacturer.nuid.includes(byte));
                sectorBlocks.push([
                    parsedCardData.manifacturer.nuid,
                    ...(filteredUid.length > 0 ? [filteredUid] : []),
                    parsedCardData.manifacturer.bcc,
                    parsedCardData.manifacturer.sak,
                    parsedCardData.manifacturer.ataq,
                    parsedCardData.manifacturer.data
                ]);
            }
            
            // Parse data blocks: split into segments based on diff positions
            // Get sector diff data from JSON
            const currentSector = diffJSON.sectors[sectorIndex];
            
            // Process each block's diff groups to create segments
            currentSector.dataValues.diffGroups.forEach((diffGroup, blockIndex) => {
                
                // Array to store data segments for current block
                const dataSegments = [];
                let currentPos = 0; // Track current position in block data
                const blockLength = currentSector.dataValues.values[0][blockIndex].length; // Get block size (typically 16 bytes)

                // Handle blocks with no differences - add entire block as single segment
                if (diffGroup.length === 0) {
                    dataSegments.push(currentSector.dataValues.values[pageNumber][blockIndex]);
                }

                // Determine block type based on dataTypes in diffJSON
                const blockTypes = diffJSON.sectors[sectorIndex].dataTypes.map((typeGroup) => { return typeGroup[blockIndex] });
                // Check if all blocks in sector are value blocks
                const isValueBlock = blockTypes.every(type => type === 'V');

                if (isValueBlock) {
                    // If block is a value block
                    const parsedValueBlocks = [
                        currentSector.dataValues.values[pageNumber][blockIndex].slice(0, 4),    // Value bytes
                        currentSector.dataValues.values[pageNumber][blockIndex].slice(4, 8),    // Inverted value bytes
                        currentSector.dataValues.values[pageNumber][blockIndex].slice(8, 12),   // Value copy bytes
                        [currentSector.dataValues.values[pageNumber][blockIndex][12]],          // Address byte
                        [currentSector.dataValues.values[pageNumber][blockIndex][13]],          // Inverted address byte
                        [currentSector.dataValues.values[pageNumber][blockIndex][14]],          // Address copy byte
                        [currentSector.dataValues.values[pageNumber][blockIndex][15]]           // Inverted address copy byte
                    ];
                    // Add parsed value blocks to segments
                    dataSegments.push(parsedValueBlocks);
                    // Skip to next iteration
                    return;
                }

                // Process each difference in the current block
                diffGroup.forEach((diff) => {
                    // Normalize diff position to [start, end] array format
                    const diffPosition = Array.isArray(diff.position) ? diff.position : [diff.position, diff.position];

                    // Add unchanged data segment before current difference
                    if (currentPos < diffPosition[0]) {
                        const preDiffSegment = currentSector.dataValues.values[pageNumber][blockIndex].slice(currentPos, diffPosition[0]);
                        dataSegments.push(preDiffSegment);
                    }
                    
                    // Add the difference segment (highlighted data)
                    const diffSegment = currentSector.dataValues.values[pageNumber][blockIndex].slice(diffPosition[0], diffPosition[1] + 1);
                    dataSegments.push(diffSegment);

                    // Add remaining unchanged data after last difference
                    const isLastDiff = diffGroup.indexOf(diff) === diffGroup.length - 1;
                    if (isLastDiff && diffPosition[1] + 1 < blockLength) {
                        const remainingDataSegment = currentSector.dataValues.values[pageNumber][blockIndex].slice(diffPosition[1] + 1, blockLength);
                        dataSegments.push(remainingDataSegment);
                    }
                    
                    // Update position tracker
                    currentPos = diffPosition[1] + 1;
                });
                
                // Add completed segments array to sector blocks
                sectorBlocks.push(dataSegments);
            });

            // Add sector trailer block
            // Sector trailer contains keyA, accessConditions, userdata, and keyB
            sectorBlocks.push([
                parsedCardData.sectors[sectorIndex].sectorTrailer.keyA,
                parsedCardData.sectors[sectorIndex].sectorTrailer.accessConditions.unParsed,
                parsedCardData.sectors[sectorIndex].sectorTrailer.userdata,
                parsedCardData.sectors[sectorIndex].sectorTrailer.keyB
            ]);

            // Add completed sector blocks to result array
            result.push(sectorBlocks);
        }
        
        return result;
    }
    
    /**
     * Processes diff information to identify linked differences between NFC cards
     * Analyzes manufacturer data differences and creates relationship mappings
     * @returns {Array} Linked difference hash identifiers or null values
     */
    function ConfigureDataLink() {
        // Exit if no diff information exists
        if (!diffJSON || !diffJSON.manifacturer) return [];
        
        // Store hash values for linked differences
        const result = [];

        // Define a constant for empty blocks (e.g., manufacturer block)
        const EMPTY_BLOCK = null;

        // Compute the number of sectors in the parsed card data
        const sectorNumber = parsedCardData.sectors.length;
        
        function computeManufacturerHashValues(diffJSON, pageNumber) {
            // Manufacturer data fields in processing order
            const manifacturerOrder = ['uid', 'bcc', 'sak', 'ataq', 'data'];
            
            // Extract diff information for each manufacturer field
            const manufacturerDiffs = manifacturerOrder.map(key => diffJSON.manifacturer[key]);
                    
            // Determine diff group membership for each element for the current page number
            const elementDiffGroups = manufacturerDiffs.map(diff => {
                // No groups means no differences
                if (!diff.diffGroups || diff.diffGroups.length === 0) {
                    // Return null so the data-link can be skipped
                    return null;
                }
                
                // Check if the current page number is directly in the diff groups for this element
                if (diff.diffGroups.includes(pageNumber)) {
                    return pageNumber;
                }
                
                // If no direct match, check if the page number is part of any group for this element
                for (const group of diff.diffGroups) {
                    if (Array.isArray(group) && group.includes(pageNumber)) {
                        return group;
                    }
                }
                
                return null;
            });
            
            // Initialize an array to hold the final hash values for each element of the manufacturer
            const finalHashValues = []

            // Collect relevant hash values based on group membership
            manufacturerDiffs.forEach((diff, index) => {
                // Skip elements without differences
                if (!diff.diffHash || diff.diffHash.length === 0) {
                    // Propagate null if no hash data is available
                    finalHashValues.push(null);
                    return;
                }
                
                // Get element's current group
                const currentGroup = elementDiffGroups[index];
                
                // Find hashes matching the current group
                const matchingHashes = diff.diffHash
                    .filter(hashData => hashData.group === currentGroup)
                    .map(hashData => hashData.hash);
                
                // Add matching hashes, assume that for each group there is an hash present. If not there was an error in the diff processing.
                finalHashValues.push(...matchingHashes);
            });

            // Return the final hash values for the manufacturer
            return finalHashValues
        }

        function computeSectorTrailerHashValues(sectorTrailer, pageNumber) {
            // Sector trailer data fields in processing order
            // sectorTrailer = {
            //     accessConditions: {
            //         diffGroups: [0, 1],
            //         diffHash: [
            //             {group: 0, hash: 'b25f05208f63dc5ab62149dc925b31b2a6fec88496fee9e01ef277e3b60c648e'},
            //             {group: 1, hash: '6525e1cffd66732a796fdbb0d6c0a37449018f62a065bacc83d6e4b5919eca84'}
            //         ],
            //         values: [
            //             [75, 68, 187],
            //             [255, 7, 128]
            //         ]
            //     },
            //     keyA: {
            //         diffGroups: [0, 1],
            //         diffHash: [
            //             {group: 0, hash: 'e9cc1f181957003c56e05a223803ece8c17aee214d93c11d11a60cafba598073'},
            //             {group: 1, hash: '8235a6fdf9b31299b8f78dc49dc5f0c53f9628e098532a9996bdad9e6233bedf'}
            //         ],
            //         values: [
            //             [160, 161, 162, 163, 164, 165],
            //             [0, 0, 0, 0, 0, 0]
            //         ]
            //     },
            //     keyB: {
            //         diffGroups: [0, 1],
            //         diffHash: [
            //             {group: 0, hash: '53f900d534999556a781ce935832ed01db2d40a8bed81841c0ceb139f76d92fb'},
            //             {group: 1, hash: 'e5546421caa06f1e1b0c204af99f1acfd3435793ac43fe6026220da04303971f'}
            //         ],
            //         values: [
            //             [67, 175, 149, 22, 54, 87],
            //             [255, 255, 255, 255, 255, 255]
            //         ]
            //     },
            //     userdata: {
            //         diffGroups: [0, 1],
            //         diffHash: [
            //             {group: 0, hash: 'a9e737ba99b3ec820b5829e0db49d1fa996c1043b8f97b671e7bd2d1ea9622cc'},
            //             {group: 1, hash: 'd6aefc22ffb66cfe6991360807cfc106ea43b6873aeb9d6f27a9031c3c29d5e5'}
            //         ],
            //         values: [
            //             [90],
            //             [105]
            //         ]
            //     }
            // }

            // Extract sector trailer fields in processing order
            const sectorTrailerOrder = ['accessConditions', 'keyA', 'keyB', 'userdata'];

            // Extract diff information for each sector trailer field
            const sectorTrailerDiffs = sectorTrailerOrder.map(key => sectorTrailer[key]);

            // Determine diff group membership for each element for the current page number
            const elementDiffGroups = sectorTrailerDiffs.map(diff => {
                // No groups means no differences
                if (!diff.diffGroups || diff.diffGroups.length === 0) {
                    // Return null so the data-link can be skipped
                    return null;
                }
                
                // Check if the current page number is directly in the diff groups for this element
                if (diff.diffGroups.includes(pageNumber)) {
                    return pageNumber;
                }
                
                // If no direct match, check if the page number is part of any group for this element
                for (const group of diff.diffGroups) {
                    if (Array.isArray(group) && group.includes(pageNumber)) {
                        return group;
                    }
                }
                
                return null;
            });

            // Initialize an array to hold the final hash values for each element of the sector trailer
            const finalHashValues = [];

            // Collect relevant hash values based on group membership
            sectorTrailerDiffs.forEach((diff, index) => {
                // Skip elements without differences
                if (!diff.diffHash || diff.diffHash.length === 0) {
                    // Propagate null if no hash data is available
                    finalHashValues.push(null);
                    return;
                }
                
                // Get element's current group
                const currentGroup = elementDiffGroups[index];
                
                // Find hashes matching the current group
                const matchingHashes = diff.diffHash
                    .filter(hashData => hashData.group === currentGroup)
                    .map(hashData => hashData.hash);
                
                // Add matching hashes, assume that for each group there is an hash present. If not there was an error in the diff processing.
                finalHashValues.push(...matchingHashes);
            });

            // Return the final hash values for the sector trailer
            return finalHashValues;
        }

        for (let sectorIndex = 0; sectorIndex < sectorNumber; sectorIndex++) {
            // Initialize an array to hold the hash values for the current sector
            const sectorHashValues = [];

            if (sectorIndex === 0) {
                // For the first sector, compute manufacturer hash values
                const manifacturerHashValues = computeManufacturerHashValues(diffJSON, pageNumber);
                sectorHashValues.push(manifacturerHashValues);
            }

            // For other sectors compute the hashes for the changed blocks, for the unchanged blocks add null placeholder
            const currentSector = diffJSON.sectors[sectorIndex];

            currentSector.dataValues.diffGroups.forEach((diffGroup, blockIndex) => {
                // Initialize an array to hold the hash values for the current block
                const blockHashValues = [];
                // Check if the block has any differences
                if (diffGroup.length === 0) {
                    // If no differences, add null placeholder
                    blockHashValues.push(EMPTY_BLOCK);
                }

                // Process each difference in the current block
                let currentPos = 0; // Track current position in block data
                const blockLength = currentSector.dataValues.values[0][blockIndex].length; // Get block size (typically 16 bytes)

                diffGroup.forEach((diff, diffIndex) => {
                    // Normalize diff position to [start, end] array format
                    const diffPosition = Array.isArray(diff.position) ? diff.position : [diff.position, diff.position];

                    // Add null placeholder for unchanged data before current diff
                    if (currentPos < diffPosition[0]) {
                        blockHashValues.push(EMPTY_BLOCK);
                    }

                    const finalHashArray = diffJSON.sectors[sectorIndex].dataValues.values.map((blockData) => {
                        return blockData[blockIndex].slice(diffPosition[0], diffPosition[1] + 1);
                    });

                    // Create a hash for the current difference segment
                    const hash = CryptoJS.SHA256(finalHashArray.join('') + JSON.stringify(diff) + blockIndex).toString();

                    // Add the hash to the block hash values
                    blockHashValues.push(hash);

                    // Update position tracker
                    currentPos = diffPosition[1] + 1;

                    // Add null placeholder for remaining unchanged data after last diff
                    const isLastDiff = diffIndex === diffGroup.length - 1;
                    if (isLastDiff && currentPos < blockLength) {
                        blockHashValues.push(EMPTY_BLOCK);
                    }
                });

                // Add the block hash values to the sector hash values
                sectorHashValues.push(blockHashValues);
            });

            // Add sector trailer hash values
            sectorHashValues.push(computeSectorTrailerHashValues(diffJSON.sectors[sectorIndex].sectorTrailer, pageNumber));

            // Add the sector hash values to the result
            result.push(sectorHashValues);
        }


        // Comptue the hashes for the sectors
        return result;
    }

    /**
     * Computes a consistent highlight color for an element based on its data-link attribute
     * @param {HTMLElement} elem - DOM element to compute color for
     * @param {number} [opacity=0.5] - Opacity level for the color (default is 0.5)
     * @param {boolean} [hex=false] - Whether to return color in hex format (default is rgba)
     * @returns {string} CSS color string in rgba format or hex format
     */
    const computeHighlightColor = (elem, opacity = 0.5, hex = false) => {
        const hash = CryptoJS.MD5(elem.dataset.link).toString(CryptoJS.enc.Hex);
        const r = parseInt(hash.slice(0, 2), 16) % 256;
        const g = parseInt(hash.slice(2, 4), 16) % 256;
        const b = parseInt(hash.slice(4, 6), 16) % 256;
        return hex ? 
            `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}` :
            `rgba(${r}, ${g}, ${b}, ${opacity})`;
    }



    function HoverFunction( blockArray ) {

        // If no block array is provided, return empty functions
        if (!Array.isArray(blockArray)) return { onHoverStart: [], onHoverEnd: [] };

        const blockSeparations = blockArray.length


        /**
         * Adds highlight styling to elements with matching data-link
         * @param {HTMLElement} elem - DOM element to highlight
         * @param {string} [color] - Optional color to use for highlighting
         */
        function AddhighlightElem(elem, color) {
            // Find all elements with matching data-link in parent container
            const elems = elem.closest('.HEXblock').parentElement.querySelectorAll(`[data-link="${elem.dataset.link}"]`);
            elems.forEach((element) => {
                element.dataset.hover = 'true';
                if (color) {
                    element.style.backgroundColor = color;
                } else {
                    element.style.backgroundColor = computeHighlightColor(element);
                };
            });
        }
    
        /**
         * Removes highlight styling from elements with matching data-link
         * @param {HTMLElement} elem - DOM element to remove highlight from
         */
        function RemovehighlightElem(elem) {        
            const elems = elem.closest('.HEXblock').parentElement.querySelectorAll(`[data-link="${elem.dataset.link}"]`);
            elems.forEach((element) => {
                element.dataset.hover = 'false';
                element.style.backgroundColor = computeHighlightColor(element, 0.2); // Reset to soft highlight color
            });
        }

        /**
         * Highlights all elements with the same data-link in the current block
         * @param {HTMLElement} elem - DOM element that triggered the highlight
         */
        function AddHighlightSameDataLink(elem) {
            const dataLink = elem.dataset.link;

            const elementsToHighlight = document.querySelectorAll(`[data-link="${dataLink}"]`);
            elementsToHighlight.forEach((element) => {
                AddhighlightElem(element);
            });
        }
    
        /**
         * Removes highlight from all elements with the same data-link in the current block
         * @param {HTMLElement} elem - DOM element that triggered the highlight removal
         */
        function RemoveHighlightSameDataLink(elem) {
            const dataLink = elem.dataset.link;
            const elementsToHighlight = document.querySelectorAll(`[data-link="${dataLink}"]`);
            elementsToHighlight.forEach((element) => {
                RemovehighlightElem(element);
            });
        }

        return {onHoverStart: Array(blockSeparations).fill(AddHighlightSameDataLink), onHoverEnd: Array(blockSeparations).fill(RemoveHighlightSameDataLink)};        
    }

    const softHighlight = (e) => {
        
        if (Object.keys(diffJSON).length === 0) return; // If there is no diff data, do not highlight

        // Highlight the block softly on hover
        [...e.children].forEach(parsedBlock => {
            if (parsedBlock.dataset.link) {
                const color = computeHighlightColor(parsedBlock, 0.2); // Compute highlight color in hex format
                // If the block has a data-link, highlight it softly
                parsedBlock.style.backgroundColor = color;
            }
        });
        
    }

    // Parse blocks data for diff visualization
    const blocksOverrides = parseBlocks();

    // Compute data links for the diff visualization
    const dataLinksOverrides = ConfigureDataLink();

    return (
        <>
            {parsedCardData.sectors.map((sector, sectorIndex) => (
                <div key={sectorIndex} className='flex flex-col gap-2 w-fit'>
                    <h1 className='text-2xl dark:text-dark-text text-light-text w-fit font-bold'>
                        {language.Sector} {sectorIndex}
                    </h1>
                    <div className='flex flex-col gap-2 w-fit'>
                        {/* Iterate over the blocks in the sector and render their contents */}
                        {
                            // Use Array.fill to create an array of 4 blocks, mapping over it to render each block
                            Array(4).fill(0).map((_, blockIndex) => {

                                const isManifacturerBlock = blockIndex === 0 && sectorIndex === 0; // Check if the block is the manufacturer block
                                const isSectorTrailerBlock = blockIndex === 3; // Check if the block is the sector trailer block
                                const type = isManifacturerBlock ? 'M' : isSectorTrailerBlock ? 'T' : sector.dataTypes[blockIndex]; // Determine the block type based on its index
                                const block = isManifacturerBlock ? parsedCardData.manifacturer : isSectorTrailerBlock ? sector.sectorTrailer : sectorIndex === 0 ? sector.dataValues[blockIndex -1] : sector.dataValues[blockIndex]; // Get the block data based on its type
                                

                                return (
                                    <Block
                                        key={blockIndex}
                                        block={block}
                                        type={type}
                                        blockIndex={blockIndex}
                                        hoverFunctionsArray={HoverFunction(blocksOverrides[sectorIndex]?.[blockIndex] || null)}
                                        {...(Object.keys(diffJSON).length !== 0 ? { dataLinkHashes: dataLinksOverrides[sectorIndex]?.[blockIndex] } : undefined)}
                                        {...(!isManifacturerBlock && !isSectorTrailerBlock && Object.keys(diffJSON).length !== 0 ? { parsedBlockOverrides: blocksOverrides[sectorIndex]?.[blockIndex] } : undefined)}
                                        text={false}
                                        callback={(e) => {softHighlight(e)}}
                                    />
                                );
                            }
                        )}
                    </div>
                    {/* Render a horizontal line to separate sectors */}
                    <hr className='border-t mt-2 dark:border-dark-text border-light-text w-full' />
                </div>
            ))}
        </>
    )
    
}



// Add the missing DiffPageUltralight component
function DiffPageUltralight({ parsedCardData, diffJSON, diffNumber }) {
    const [language, setLanguage] = useState(JSON.parse(sessionStorage.getItem('language')) || null);

    useEffect(() => {
        const loadLanguage = async () => {
            const files = sessionStorage.getItem('language') ? JSON.parse(sessionStorage.getItem('language')) : null;
            setLanguage(files);
        };
        loadLanguage();
    }, []);

    return (
        <div className="flex flex-col gap-2">
            <h1 className="text-2xl dark:text-dark-text text-light-text w-fit font-bold">
                {language?.UltralightCard || "Ultralight Card"}
            </h1>
            <div className="text-lg">
                {language?.NotImplemented || "Ultralight diff view not implemented yet"}
            </div>
        </div>
    );
}



export default Diff